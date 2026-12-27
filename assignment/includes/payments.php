<?php
declare(strict_types=1);

function payment_receiver_account(string $bank): string
{
    $config = app_config()['check_et'];
    $account = match ($bank) {
        'telebirr' => trim((string) $config['telebirr_account']),
        'cbe' => trim((string) $config['cbe_account']),
        default => '',
    };

    return $account;
}

function normalize_payment_account(?string $account): string
{
    $digits = preg_replace('/\D+/', '', (string) $account);
    $digits = is_string($digits) ? $digits : '';

    if (strlen($digits) === 12 && str_starts_with($digits, '251')) {
        return '0' . substr($digits, 3);
    }

    return $digits;
}

function payment_receiver_matches(string $configuredAccount, ?string $verifiedAccount): bool
{
    $verified = normalize_payment_account($verifiedAccount);
    if ($verified === '') {
        return true;
    }

    $configured = normalize_payment_account($configuredAccount);
    return $configured !== '' && hash_equals($configured, $verified);
}

function normalize_payment_timestamp(?string $value): ?int
{
    if ($value === null) {
        return null;
    }

    $value = trim($value);
    if ($value === '') {
        return null;
    }

    if (preg_match('/^\d{14}$/', $value) === 1) {
        $date = DateTimeImmutable::createFromFormat('YmdHis', $value, new DateTimeZone('+03:00'));
        return $date instanceof DateTimeImmutable ? $date->getTimestamp() : null;
    }

    if (preg_match('/^\d{8}$/', $value) === 1) {
        $date = DateTimeImmutable::createFromFormat('!Ymd', $value, new DateTimeZone('+03:00'));
        return $date instanceof DateTimeImmutable ? $date->getTimestamp() : null;
    }

    if (preg_match('/^\d{10,19}$/', $value) === 1) {
        return (int) (strlen($value) >= 13 ? substr($value, 0, 10) : $value);
    }

    if (preg_match('/^(.*?)\s+(EAT|CAT|UTC|GMT)$/i', $value, $matches) === 1) {
        $zone = strtoupper($matches[2]);
        $suffix = match ($zone) {
            'EAT' => '+03:00',
            'CAT' => '+02:00',
            default => 'Z',
        };
        $value = rtrim($matches[1]) . $suffix;
    }

    try {
        $date = new DateTimeImmutable($value, new DateTimeZone('+03:00'));
        return $date->getTimestamp();
    } catch (Throwable $error) {
        return null;
    }
}

function payment_timestamp_is_fresh(
    ?string $rawTimestamp,
    string $bank,
    int $bookingCreatedAt,
    int $now,
    int $windowSeconds,
    int $skewSeconds
): array {
    if ($rawTimestamp === null || trim($rawTimestamp) === '') {
        return [true, null];
    }

    $timestamp = normalize_payment_timestamp($rawTimestamp);
    if ($timestamp === null) {
        return [true, null];
    }

    if ($timestamp > $now + $skewSeconds) {
        return [false, $timestamp];
    }

    if ($timestamp < $bookingCreatedAt - $skewSeconds) {
        return [false, $timestamp];
    }

    if ($now - $timestamp > $windowSeconds) {
        return [false, $timestamp];
    }

    return [true, $timestamp];
}

function payment_amount_matches(float $expected, float $received): bool
{
    if ($received + 0.0001 < $expected) {
        return false;
    }

    return ($received - $expected) <= max(1.0, $expected * 0.01);
}

function process_payment_verification(
    PDO $db,
    string $bookingRef,
    string $bank,
    string $reference
): array {
    $fail = static function (string $code, string $message): array {
        return ['ok' => false, 'code' => $code, 'message' => $message];
    };
    $pass = static function (string $code, string $message): array {
        return ['ok' => true, 'code' => $code, 'message' => $message];
    };

    if (!in_array($bank, ['telebirr', 'cbe'], true)) {
        return $fail('INVALID_BANK', 'Choose Telebirr or CBE.');
    }

    $reference = trim($reference);
    if (preg_match('/^[A-Za-z0-9._-]{4,80}$/', $reference) !== 1) {
        return $fail(
            'INVALID_REFERENCE',
            'Transaction reference must be 4-80 characters using letters, numbers, dots, dashes, or underscores.'
        );
    }

    $booking = find_booking($db, $bookingRef);
    if (!$booking) {
        return $fail('NOT_FOUND', 'We could not find this booking.');
    }

    if ($booking['status'] === 'CONFIRMED') {
        return $pass('ALREADY_CONFIRMED', 'This booking is already confirmed.');
    }

    if ($booking['status'] !== 'PENDING_PAYMENT' || ($booking['payment_status'] ?? '') !== 'PENDING') {
        return $fail('BOOKING_INACTIVE', 'This booking is no longer awaiting payment. Please start a new booking.');
    }

    $account = payment_receiver_account($bank);
    if ($account === '') {
        return $fail('NO_RECEIVER_ACCOUNT', 'No receiving account is configured for ' . bank_label($bank) . '.');
    }

    $duplicate = $db->prepare(
        'SELECT booking_id FROM payments WHERE provider_reference = ? AND booking_id <> ? LIMIT 1'
    );
    $duplicate->execute([$reference, (int) $booking['booking_id']]);
    if ($duplicate->fetch()) {
        return $fail('DUPLICATE_REFERENCE', 'This transaction reference has already been used.');
    }

    $checkConfig = app_config()['check_et'];
    $client = new CheckEtClient($checkConfig);
    $expected = round((float) $booking['total_amount'], 2);
    $idempotencyKey = hash('sha256', implode('|', [
        'menaheriya',
        (string) $booking['booking_ref'],
        (string) ($booking['payment_id'] ?? '0'),
        $bank,
        strtoupper($reference),
    ]));

    try {
        $verified = check_et_verify_with_retry(
            client: $client,
            bank: $bank,
            reference: $reference,
            accountNumber: $bank === 'cbe' ? $account : null,
            expectedAmount: $expected,
            maxAgeMinutes: (int) $checkConfig['window_minutes'],
            idempotencyKey: $idempotencyKey
        );
    } catch (CheckEtError $error) {
        if ($error->duplicate) {
            return $fail(
                'PAYMENT_ALREADY_VERIFIED',
                'This payment reference has already been verified and cannot be used again. Contact the terminal admin if you need help.'
            );
        }
        if ($error->timedOut) {
            $message = 'The bank took too long to respond. Your payment is safe - please wait a moment and try again.';
        } elseif ($error->transient) {
            $message = 'The bank is temporarily unavailable, so we could not verify your payment yet. Please try again in a moment.';
        } else {
            $message = $error->getMessage() !== '' ? $error->getMessage() : 'Check.et verification failed.';
        }

        return $fail('CHECK_ET_ERROR', $message);
    } catch (Throwable $error) {
        error_log('Check.et verification error: ' . $error->getMessage());
        return $fail('CHECK_ET_ERROR', 'We could not verify the payment right now. Please try again in a moment.');
    }

    $received = round((float) $verified['amount'], 2);

    if (strtoupper((string) ($verified['currency'] ?? '')) !== 'ETB') {
        return $fail('CURRENCY_MISMATCH', 'The verified payment currency does not match ETB.');
    }

    if (strtolower((string) ($verified['bank'] ?? '')) !== $bank) {
        return $fail('BANK_MISMATCH', 'The verified payment was not made with the selected bank.');
    }

    if (!in_array(strtolower(trim((string) ($verified['status'] ?? ''))), ['completed', 'complete', 'success', 'successful', 'verified', 'paid'], true)) {
        return $fail('PAYMENT_NOT_COMPLETED', 'The bank reports that this payment is not completed.');
    }

    if (!payment_receiver_matches($account, $verified['receiver_account'] ?? null)) {
        return $fail('RECEIVER_MISMATCH', 'This payment was not sent to the configured receiving account.');
    }

    $db->beginTransaction();

    try {
        $lock = $db->prepare(
            'SELECT b.*, p.payment_id, p.status AS payment_status, t.status AS trip_status
             FROM bookings b
             JOIN payments p ON p.booking_id = b.booking_id
             JOIN trips t ON t.trip_id = b.trip_id
             WHERE b.booking_id = ?
             FOR UPDATE'
        );
        $lock->execute([(int) $booking['booking_id']]);
        $locked = $lock->fetch();

        if (!$locked) {
            $db->rollBack();
            return $fail('NOT_FOUND', 'We could not find this booking.');
        }

        if ($locked['status'] === 'CONFIRMED') {
            $db->commit();
            return $pass('ALREADY_CONFIRMED', 'This booking is already confirmed.');
        }

        if ($locked['status'] !== 'PENDING_PAYMENT' || $locked['payment_status'] !== 'PENDING') {
            $db->rollBack();
            return $fail('BOOKING_INACTIVE', 'This booking is no longer awaiting payment. Please start a new booking.');
        }

        if ($locked['trip_status'] === 'CANCELLED') {
            $db->rollBack();
            return $fail(
                'TRIP_UNAVAILABLE',
                'This trip is no longer open for payment confirmation. If you already sent money, contact the Bahirdar terminal admin with your transaction reference.'
            );
        }

        $expiresAt = strtotime((string) $locked['expires_at']);
        if ($expiresAt === false || $expiresAt <= time()) {
            $expiredBooking = $db->prepare(
                "UPDATE bookings SET status = 'PAYMENT_FAILED', updated_at = NOW()
                 WHERE booking_id = ? AND status = 'PENDING_PAYMENT'"
            );
            $expiredBooking->execute([(int) $locked['booking_id']]);

            if ($expiredBooking->rowCount() > 0) {
                restore_trip_seats($db, (int) $locked['trip_id'], (int) $locked['seats']);
            }

            $expiredPayment = $db->prepare(
                "UPDATE payments SET status = 'FAILED', updated_at = NOW()
                 WHERE payment_id = ? AND status = 'PENDING'"
            );
            $expiredPayment->execute([(int) $locked['payment_id']]);

            $db->commit();
            return $fail(
                'BOOKING_EXPIRED',
                'Your seat hold expired before the payment could be confirmed. If you already sent money, contact the terminal admin with your transaction reference.'
            );
        }

        $expected = round((float) $locked['total_amount'], 2);
        if (!payment_amount_matches($expected, $received)) {
            $db->rollBack();
            return $fail(
                'AMOUNT_MISMATCH',
                'Amount mismatch. This booking needs ' . format_etb($expected) . ' but the verified payment shows ' . format_etb($received) . '.'
            );
        }

        $now = time();
        $createdAt = strtotime((string) $locked['created_at']);
        if ($createdAt === false) {
            $createdAt = $now;
        }

        [$isFresh] = payment_timestamp_is_fresh(
            $verified['transaction_date'],
            $bank,
            $createdAt,
            $now,
            (int) $checkConfig['window_minutes'] * 60,
            (int) $checkConfig['clock_skew_seconds']
        );

        if (!$isFresh) {
            $db->rollBack();
            return $fail(
                'PAYMENT_TIME',
                'That payment timestamp is outside the allowed payment window for this booking. Please check that you entered the current transaction reference.'
            );
        }

        $usedElsewhere = $db->prepare(
            'SELECT payment_id FROM payments
             WHERE provider_reference = ? AND payment_id <> ?
             LIMIT 1 FOR UPDATE'
        );
        $usedElsewhere->execute([$reference, (int) $locked['payment_id']]);
        if ($usedElsewhere->fetch()) {
            $db->rollBack();
            return $fail('DUPLICATE_REFERENCE', 'This transaction reference has already been used.');
        }

        $updatePayment = $db->prepare(
            "UPDATE payments
             SET provider_reference = ?,
                 bank = ?,
                 gateway_amount = ?,
                 currency = ?,
                 status = 'SUCCESS',
                 payer_name = ?,
                 receiver_name = ?,
                 gateway_status = ?,
                 verified_at = NOW(),
                 updated_at = NOW()
             WHERE payment_id = ? AND status = 'PENDING'"
        );
        $updatePayment->execute([
            $reference,
            $bank,
            $received,
            $verified['currency'] !== '' ? $verified['currency'] : 'ETB',
            $verified['payer_name'],
            $verified['receiver_name'],
            $verified['status'],
            (int) $locked['payment_id'],
        ]);

        if ($updatePayment->rowCount() !== 1) {
            $db->rollBack();
            return $fail('BOOKING_INACTIVE', 'This payment is no longer pending. Please refresh the page.');
        }

        $confirm = $db->prepare(
            "UPDATE bookings SET status = 'CONFIRMED', updated_at = NOW()
             WHERE booking_id = ? AND status = 'PENDING_PAYMENT'"
        );
        $confirm->execute([(int) $locked['booking_id']]);

        if ($confirm->rowCount() !== 1) {
            $db->rollBack();
            return $fail('BOOKING_INACTIVE', 'This booking is no longer awaiting payment. Please refresh the page.');
        }

        $db->commit();
        return $pass('CONFIRMED', 'Payment verified. Your seats are confirmed.');
    } catch (Throwable $error) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }

        error_log('Payment confirmation error: ' . $error->getMessage());

        if ($error instanceof PDOException && (string) $error->getCode() === '23000') {
            return $fail('DUPLICATE_REFERENCE', 'This transaction reference has already been used.');
        }

        return $fail(
            'INTERNAL_ERROR',
            'Something went wrong while confirming your payment. Your seats are still reserved - please try again.'
        );
    }
}
