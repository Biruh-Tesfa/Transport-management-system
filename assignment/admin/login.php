<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';

if (is_admin()) {
    redirect('admin/index.php');
}

$db = db();
$errors = [];
$email = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();

    $email = strtolower(trim((string) ($_POST['email'] ?? '')));
    $password = (string) ($_POST['password'] ?? '');

    if ($email === '' || $password === '') {
        $errors['general'] = 'Enter the admin email and password.';
    } else {
        $statement = $db->prepare('SELECT * FROM users WHERE email = ? AND role = ? LIMIT 1');
        $statement->execute([$email, 'admin']);
        $admin = $statement->fetch();

        if (!$admin || !password_verify($password, (string) $admin['password_hash'])) {
            $errors['general'] = 'Invalid admin email or password.';
        } else {
            if (password_needs_rehash((string) $admin['password_hash'], PASSWORD_DEFAULT)) {
                $rehash = $db->prepare('UPDATE users SET password_hash = ? WHERE user_id = ?');
                $rehash->execute([password_hash($password, PASSWORD_DEFAULT), (int) $admin['user_id']]);
            }

            login_user($admin);
            flash('success', 'Signed in as admin.');
            redirect('admin/index.php');
        }
    }
}

$pageTitle = 'Admin sign in';
$activeNav = '';
require dirname(__DIR__) . '/includes/header.php';
?>

<div class="container">
    <div class="auth-shell auth-admin">
        <aside class="auth-aside">
            <div>
                <p class="eyebrow eyebrow-light">Admin</p>
                <h2>Admin sign in</h2>
                <p class="auth-aside-text">Manage routes, trips, and bookings for Bahirdar terminal.</p>
            </div>
            <ul class="auth-points">
                <li>Add and edit routes</li>
                <li>Add trips and seats</li>
                <li>View all bookings</li>
            </ul>
        </aside>

        <section class="auth-card">
            <h1>Admin sign in</h1>
            <p class="auth-sub">Use the admin account from <code>seed.sql</code>.</p>

            <?php if ($errors): ?>
                <div class="alert alert-error" role="alert">
                    <div>
                        <ul class="error-list">
                            <?php foreach ($errors as $message): ?>
                                <li><?= e($message) ?></li>
                            <?php endforeach; ?>
                        </ul>
                    </div>
                </div>
            <?php endif; ?>

            <form method="post" action="<?= e(url('admin/login.php')) ?>" class="form-grid">
                <?= csrf_field() ?>

                <div class="field">
                    <label for="admin-email">Admin email</label>
                    <input id="admin-email" name="email" type="email" class="input" value="<?= e($email) ?>" autocomplete="username" required autofocus>
                </div>

                <div class="field">
                    <label for="admin-password">Password</label>
                    <div class="password-wrap">
                        <input id="admin-password" name="password" type="password" class="input" autocomplete="current-password" required>
                        <button class="password-toggle" type="button" data-toggle-password="admin-password" aria-label="Show password">Show</button>
                    </div>
                </div>

                <button class="btn btn-primary btn-block" type="submit">Sign in</button>
            </form>

            <p class="auth-note"><a href="<?= e(url('index.php')) ?>">Back to ticket booking</a></p>
        </section>
    </div>
</div>

    </main>
</div>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
