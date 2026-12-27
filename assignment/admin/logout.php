<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    redirect('admin/login.php');
}

verify_csrf();
logout_user();
flash('success', 'Signed out.');
redirect('admin/login.php');
