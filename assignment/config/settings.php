<?php
declare(strict_types=1);

function app_env(string $key, string $default = ''): string
{
    $value = getenv($key);
    if ($value === false || $value === '') {
        $value = $_ENV[$key] ?? $_SERVER[$key] ?? null;
    }

    return $value === null || $value === '' ? $default : (string) $value;
}

function detect_base_url(): string
{
    $configured = app_env('APP_BASE_URL', '');
    if ($configured !== '') {
        return rtrim($configured, '/');
    }

    $documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
    $appRoot = realpath(dirname(__DIR__));

    if ($documentRoot !== false && $appRoot !== false) {
        $normalizedRoot = rtrim(str_replace('\\', '/', $documentRoot), '/');
        $normalizedApp = rtrim(str_replace('\\', '/', $appRoot), '/');

        if ($normalizedRoot !== '' && str_starts_with($normalizedApp . '/', $normalizedRoot . '/')) {
            $relative = substr($normalizedApp, strlen($normalizedRoot));
            return rtrim('/' . trim((string) $relative, '/'), '/');
        }
    }

    return '/assignment';
}

function app_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }

    $config = [
        'timezone' => app_env('APP_TIMEZONE', 'Africa/Addis_Ababa'),
        'base_url' => detect_base_url(),
        'db' => [
            'host' => app_env('DB_HOST', '127.0.0.1'),
            'port' => app_env('DB_PORT', '3306'),
            'name' => app_env('DB_NAME', 'menaheriya_assignment'),
            'user' => app_env('DB_USER', 'root'),
            'pass' => app_env('DB_PASS', ''),
        ],
        'check_et' => [
            'api_key' => app_env('CHECK_ET_API_KEY', 'chk_8v8tc6TfSKeT7I1hvw9A8CG4KMgSOZwQJ6Bd2ew0'),
            'api_base' => rtrim(app_env('CHECK_ET_API_BASE', 'https://api.check.et/api/v1'), '/'),
            'telebirr_account' => trim(app_env('CHECK_ET_TELEBIRR_ACCOUNT', '0903629496')),
            'cbe_account' => trim(app_env('CHECK_ET_CBE_ACCOUNT', '1000653339562')),
            'timeout_ms' => max(1000, (int) app_env('CHECK_ET_TIMEOUT_MS', '45000')),
            'window_minutes' => max(1, (int) app_env('PAYMENT_TIME_WINDOW_MINUTES', '30')),
            'clock_skew_seconds' => max(0, (int) app_env('PAYMENT_CLOCK_SKEW_SECONDS', '300')),
            'hold_minutes' => max(1, (int) app_env('BOOKING_HOLD_MINUTES', '15')),
        ],
    ];

    return $config;
}
