<?php
declare(strict_types=1);

function auth_user(): ?array
{
    $user = $_SESSION['user'] ?? null;
    return is_array($user) ? $user : null;
}

function is_logged_in(): bool
{
    return auth_user() !== null;
}

function is_admin(): bool
{
    return (auth_user()['role'] ?? '') === 'admin';
}

function login_user(array $user): void
{
    session_regenerate_id(true);
    unset($_SESSION['csrf_token']);

    $_SESSION['user'] = [
        'user_id' => (int) $user['user_id'],
        'full_name' => (string) $user['full_name'],
        'phone' => (string) $user['phone'],
        'email' => (string) $user['email'],
        'role' => (string) $user['role'],
    ];
}

function logout_user(): void
{
    $_SESSION = [];

    if (session_status() === PHP_SESSION_ACTIVE) {
        session_regenerate_id(true);
        unset($_SESSION['csrf_token']);
    }
}

function current_relative_path(): string
{
    $request = (string) ($_SERVER['REQUEST_URI'] ?? '');
    $path = (string) parse_url($request, PHP_URL_PATH);
    $query = parse_url($request, PHP_URL_QUERY);
    $base = app_config()['base_url'];

    if ($base !== '' && ($path === $base || str_starts_with($path, $base . '/'))) {
        $path = substr($path, strlen($base));
    }

    $path = ltrim($path, '/');
    if ($path === '') {
        $path = 'index.php';
    }

    return is_string($query) && $query !== '' ? $path . '?' . $query : $path;
}

function require_admin(): void
{
    if (!is_admin()) {
        flash('error', 'Admin access is required.');
        redirect('admin/login.php');
    }
}
