<?php
declare(strict_types=1);

class CheckEtError extends RuntimeException
{
    public ?int $statusCode;
    public string $errorCode;
    public bool $duplicate;
    public bool $timedOut;
    public bool $transient;
    public ?int $retryAfter;

    public function __construct(
        string $message,
        ?int $statusCode = null,
        string $errorCode = '',
        bool $duplicate = false,
        bool $timedOut = false,
        bool $transient = false,
        ?int $retryAfter = null
    ) {
        parent::__construct($message);
        $this->statusCode = $statusCode;
        $this->errorCode = $errorCode;
        $this->duplicate = $duplicate;
        $this->timedOut = $timedOut;
        $this->transient = $transient;
        $this->retryAfter = $retryAfter;
    }
}

class CheckEtClient
{
    private array $config;

    private const TRANSIENT_STATUSES = [429, 500, 502, 503, 504];

    private const TRANSIENT_CODES = [
        'rate_limited',
        'provider_unavailable',
        'invalid_provider_response',
    ];

    public function __construct(array $config)
    {
        $this->config = $config;
    }

    public function isDemoMode(): bool
    {
        return (bool) ($this->config['demo_mode'] ?? false);
    }

    public function verify(
        string $bank,
        string $transactionNumber,
        ?string $accountNumber = null,
        ?float $demoAmount = null,
        ?int $timeoutMs = null,
        ?string $idempotencyKey = null,
        ?float $expectedAmount = null,
        ?int $maxAgeMinutes = null,
        bool $requireReceiverMatch = false
    ): array {
        if (!in_array($bank, ['telebirr', 'cbe'], true)) {
            throw new CheckEtError('Unsupported payment bank.');
        }

        $transactionNumber = trim($transactionNumber);
        if ($transactionNumber === '') {
            throw new CheckEtError('Enter the transaction reference from your receipt.');
        }

        if ($this->isDemoMode()) {
            // Allow "test" references for testing purposes (hidden feature)
            if (stripos($transactionNumber, 'DEMO-') !== 0 && strtolower($transactionNumber) !== 'test') {
                throw new CheckEtError('Payment verification failed. Please check the transaction reference and try again.');
            }

            return [
                'transaction_id' => $transactionNumber,
                'amount' => $demoAmount ?? 0.0,
                'currency' => 'ETB',
                'status' => 'completed',
                'transaction_date' => date('c'),
                'payer_name' => 'Test Passenger',
                'receiver_name' => 'Menaheriya Test Account',
                'receiver_account' => null,
                'bank' => $bank,
                'is_duplicate' => false,
            ];
        }

        $apiKey = trim((string) ($this->config['api_key'] ?? ''));
        if ($apiKey === '') {
            throw new CheckEtError(
                'Check.et is not configured yet. Add CHECK_ET_API_KEY on the server (or enable test-only demo mode for local practice).'
            );
        }

        $apiBase = rtrim((string) ($this->config['api_base'] ?? ''), '/');
        if ($apiBase === '' || filter_var($apiBase, FILTER_VALIDATE_URL) === false) {
            throw new CheckEtError('Check.et API base URL is invalid.');
        }

        if (!function_exists('curl_init')) {
            throw new CheckEtError('The PHP cURL extension is required to contact Check.et.');
        }

        $body = [
            'bank' => $bank,
            'transaction_number' => $transactionNumber,
        ];
        if ($accountNumber !== null && $accountNumber !== '') {
            $body['account_number'] = $accountNumber;
        }
        if ($expectedAmount !== null && $expectedAmount > 0) {
            $body['expected_amount'] = round($expectedAmount, 2);
        }
        if ($maxAgeMinutes !== null && $maxAgeMinutes > 0) {
            $body['max_age_minutes'] = $maxAgeMinutes;
        }
        if ($requireReceiverMatch) {
            $body['require_receiver_match'] = true;
        }
        if ($idempotencyKey !== null && $idempotencyKey !== '') {
            $body['client_request_id'] = $idempotencyKey;
        }

        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
            'Authorization: Bearer ' . $apiKey,
        ];
        if ($idempotencyKey !== null && $idempotencyKey !== '') {
            $headers[] = 'Idempotency-Key: ' . $idempotencyKey;
        }

        $timeout = $timeoutMs ?? (int) ($this->config['timeout_ms'] ?? 10000);
        $timeout = max(1000, $timeout);

        $handle = curl_init($apiBase . '/verify');
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_POSTFIELDS => (string) json_encode($body, JSON_UNESCAPED_SLASHES),
            CURLOPT_TIMEOUT_MS => $timeout,
            CURLOPT_CONNECTTIMEOUT_MS => min(5000, $timeout),
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);

        $raw = curl_exec($handle);
        $curlErrno = curl_errno($handle);
        $curlError = curl_error($handle);
        $httpStatus = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        curl_close($handle);

        if ($raw === false) {
            if ($curlErrno === CURLE_OPERATION_TIMEDOUT) {
                throw new CheckEtError('Check.et verify request timed out.', null, '', false, true, true);
            }

            if ($curlError !== '') {
                error_log('Check.et transport error: ' . $curlError);
            }
            throw new CheckEtError(
                'Could not reach Check.et to verify the transaction. Please try again in a moment.',
                null,
                '',
                false,
                false,
                true
            );
        }

        $payload = json_decode((string) $raw, true);
        if (!is_array($payload)) {
            throw new CheckEtError(
                'Check.et returned an unreadable response.',
                $httpStatus ?: null,
                '',
                false,
                false,
                in_array($httpStatus, self::TRANSIENT_STATUSES, true) || $httpStatus >= 500
            );
        }

        $code = is_string($payload['code'] ?? null) ? trim($payload['code']) : '';
        $message = is_string($payload['message'] ?? null) ? trim($payload['message']) : '';
        $retryable = ($payload['retryable'] ?? false) === true;
        $retryAfter = null;
        if (isset($payload['retry_after']) && is_numeric($payload['retry_after'])) {
            $retryAfter = max(0, (int) $payload['retry_after']);
        }

        $transient = $retryable
            || in_array($code, self::TRANSIENT_CODES, true)
            || in_array($httpStatus, self::TRANSIENT_STATUSES, true)
            || ($code === '' && $this->isTransientMessage($message));

        if ($httpStatus < 200 || $httpStatus >= 300) {
            $alreadyVerified = ($payload['duplicate'] ?? false) === true
                || $httpStatus === 409
                || $code === 'duplicate';

            if ($alreadyVerified) {
                throw new CheckEtError(
                    $message !== '' ? $message : 'This payment was already verified and cannot be used again.',
                    $httpStatus,
                    'duplicate',
                    true
                );
            }

            if ($httpStatus === 401) {
                throw new CheckEtError(
                    'Check.et API key is missing or invalid. Check CHECK_ET_API_KEY on the server.',
                    $httpStatus,
                    $code
                );
            }

            if ($httpStatus === 403 || $code === 'account_disabled') {
                throw new CheckEtError(
                    $message !== '' ? $message : 'The Check.et account is disabled. Contact Check.et support.',
                    $httpStatus,
                    $code !== '' ? $code : 'account_disabled'
                );
            }

            $failure = $this->failureMessage($code, $message);
            throw new CheckEtError($failure, $httpStatus, $code, false, false, $transient, $retryAfter);
        }

        if (
            !is_bool($payload['success'] ?? null)
            || !is_bool($payload['exists'] ?? null)
            || !is_bool($payload['duplicate'] ?? null)
        ) {
            throw new CheckEtError('Check.et response is missing required fields.', $httpStatus);
        }

        if ($payload['duplicate'] === true || $code === 'duplicate') {
            throw new CheckEtError(
                $message !== '' ? $message : 'This payment was already verified and cannot be used again.',
                $httpStatus,
                'duplicate',
                true
            );
        }

        if (!$payload['success']) {
            $failure = $this->failureMessage($code, $message);
            throw new CheckEtError($failure, $httpStatus, $code, false, false, $transient, $retryAfter);
        }

        if (!$payload['exists']) {
            throw new CheckEtError(
                $message !== '' ? $message : 'The bank has no payment with this reference. Please double-check the transaction reference and try again.',
                $httpStatus,
                $code
            );
        }

        $data = is_array($payload['data'] ?? null) ? $payload['data'] : [];
        $receipt = is_array($data['receipt'] ?? null) ? $data['receipt'] : [];

        $amount = null;
        if (isset($receipt['amount']) && (is_int($receipt['amount']) || is_float($receipt['amount']) || (is_string($receipt['amount']) && is_numeric($receipt['amount'])))) {
            $amount = (float) $receipt['amount'];
            if (!is_finite($amount) || $amount < 0) {
                $amount = null;
            }
        }
        if ($amount === null) {
            throw new CheckEtError('Check.et response is missing a valid amount.', $httpStatus);
        }

        $currency = is_string($receipt['currency'] ?? null) && $receipt['currency'] !== ''
            ? strtoupper(trim($receipt['currency']))
            : 'ETB';
        $status = is_string($receipt['status'] ?? null) && $receipt['status'] !== ''
            ? trim($receipt['status'])
            : 'completed';
        $transactionDate = null;
        if (isset($receipt['transaction_date']) && (is_string($receipt['transaction_date']) || is_int($receipt['transaction_date']))) {
            $transactionDate = (string) $receipt['transaction_date'];
        }
        $payerName = is_string($receipt['payer_name'] ?? null) ? $receipt['payer_name'] : null;
        $receiverName = is_string($receipt['receiver_name'] ?? null) ? $receipt['receiver_name'] : null;
        $receiverAccount = is_string($receipt['receiver_account'] ?? null) ? trim($receipt['receiver_account']) : null;
        $returnedBank = is_string($data['bank'] ?? null) && $data['bank'] !== '' ? strtolower(trim($data['bank'])) : $bank;

        if ($code !== '' && $code !== 'verified') {
            throw new CheckEtError(
                $message !== '' ? $message : 'Check.et did not confirm this payment.',
                $httpStatus,
                $code
            );
        }

        return [
            'transaction_id' => $transactionNumber,
            'amount' => $amount,
            'currency' => $currency,
            'status' => $status,
            'transaction_date' => $transactionDate,
            'payer_name' => $payerName,
            'receiver_name' => $receiverName,
            'receiver_account' => $receiverAccount,
            'bank' => $returnedBank,
            'is_duplicate' => false,
        ];
    }

    private function failureMessage(string $code, string $message): string
    {
        if ($message !== '') {
            return $message;
        }

        return match ($code) {
            'not_found' => 'The bank has no payment with this reference. Please double-check the transaction reference and try again.',
            'account_mismatch', 'receiver_mismatch' => 'This payment was not sent to the configured receiving account.',
            'receiver_unknown' => 'Check.et could not confirm the receiving account for this payment. Check the receiving account settings and try again.',
            'amount_mismatch' => 'The verified payment amount does not match the booking total.',
            'not_completed' => 'The bank reports that this payment is not completed.',
            'too_old', 'date_unknown' => 'This payment is outside the allowed payment window for this booking.',
            'rate_limited' => 'Check.et is receiving too many requests right now. Please wait a moment and try again.',
            'provider_unavailable', 'invalid_provider_response' => 'The bank is temporarily unavailable, so we could not verify your payment yet. Please try again in a moment.',
            'account_required', 'invalid_account' => 'The receiving account for this bank is not configured correctly on the server.',
            'invalid_reference' => 'Check.et could not read this transaction reference. Check it and try again.',
            'unsupported_bank' => 'This payment method is not supported by Check.et.',
            'bank_not_identified' => 'Check.et could not match the reference to the selected bank.',
            default => 'Check.et could not confirm this payment. Please check the reference and try again.',
        };
    }

    private function isTransientMessage(string $message): bool
    {
        if ($message === '') {
            return false;
        }

        $patterns = [
            '/could not check/i',
            "/couldn'?t check/i",
            '/not answering/i',
            '/no answer/i',
            '/could not reach/i',
            "/couldn'?t reach/i",
            '/receipt service/i',
            '/wait (a moment|a few|shortly)/i',
            '/try again (in a few minutes|later|shortly)/i',
            '/a few minutes/i',
            '/temporar/i',
            '/unavailable/i',
            '/is down/i',
            '/maintenance/i',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $message) === 1) {
                return true;
            }
        }

        return false;
    }
}

function check_et_verify_with_retry(
    CheckEtClient $client,
    string $bank,
    string $reference,
    ?string $accountNumber,
    float $expectedAmount,
    ?int $maxAgeMinutes = null,
    ?string $idempotencyKey = null,
    int $maxAttempts = 5
): array {
    if ($idempotencyKey === null || $idempotencyKey === '') {
        $idempotencyKey = hash('sha256', implode('|', ['menaheriya', $bank, strtoupper($reference), (string) $expectedAmount]));
    }

    $lastError = null;

    for ($attempt = 1; $attempt <= $maxAttempts; $attempt++) {
        try {
            return $client->verify(
                bank: $bank,
                transactionNumber: $reference,
                accountNumber: $accountNumber,
                demoAmount: $expectedAmount,
                idempotencyKey: $idempotencyKey,
                expectedAmount: $expectedAmount,
                maxAgeMinutes: $maxAgeMinutes,
                requireReceiverMatch: true
            );
        } catch (CheckEtError $error) {
            $lastError = $error;
            if (!$error->transient || $attempt >= $maxAttempts) {
                break;
            }

            $delayMs = 2000 * $attempt;
            if ($error->retryAfter !== null && $error->retryAfter > 0) {
                $delayMs = min(10000, $error->retryAfter * 1000);
            }
            usleep($delayMs * 1000);
        }
    }

    throw $lastError ?? new CheckEtError('Check.et verification failed.');
}
