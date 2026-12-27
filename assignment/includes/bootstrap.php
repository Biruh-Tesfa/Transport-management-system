<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/settings.php';
date_default_timezone_set(app_config()['timezone']);

if (session_status() !== PHP_SESSION_ACTIVE) {
    $isHttps = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

require_once dirname(__DIR__) . '/config/conn.php';
require_once __DIR__ . '/functions.php';
require_once dirname(__DIR__) . '/config/auth.php';
require_once __DIR__ . '/check_et.php';
require_once __DIR__ . '/payments.php';
