<?php
declare(strict_types=1);

$layout = $layout ?? 'public';
$activeNav = $activeNav ?? '';
$pageTitle = $pageTitle ?? 'Menaheriya';
$documentTitle = $layout === 'admin'
    ? $pageTitle . ' | Menaheriya Admin'
    : $pageTitle . ' | Menaheriya Bahirdar Terminal';
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="Menaheriya - book bus and minibus seats from Bahirdar terminal and verify payment with Check.et.">
    <title><?= e($documentTitle) ?></title>
    <link rel="stylesheet" href="<?= e(url('assets/css/style.css')) ?>">
</head>
<?php if ($layout === 'admin'): ?>
<body class="admin-body">
<a class="skip-link" href="#main-content">Skip to content</a>
<header class="admin-topbar">
    <div class="admin-topbar-inner">
        <button class="nav-toggle admin-nav-toggle" type="button" data-nav-toggle="admin-sidebar" aria-controls="admin-sidebar" aria-expanded="false">
            <span class="sr-only">Open admin navigation</span>
            <span></span><span></span><span></span>
        </button>

        <a class="brand" href="<?= e(url('admin/index.php')) ?>" aria-label="Menaheriya admin home">
            <span class="brand-mark" aria-hidden="true"><span></span></span>
            <span class="brand-text">
                <strong>Menaheriya</strong>
                <small>Admin console</small>
            </span>
        </a>

        <div class="admin-topbar-actions">
            <a class="topbar-link" href="<?= e(url('index.php')) ?>">Passenger site</a>
            <?php if (is_admin()): ?>
                <span class="topbar-user"><?= e(auth_user()['full_name'] ?? 'Admin') ?></span>
                <form method="post" action="<?= e(url('admin/logout.php')) ?>" class="topbar-logout">
                    <?= csrf_field() ?>
                    <button class="topbar-button" type="submit">Log out</button>
                </form>
            <?php endif; ?>
        </div>
    </div>
</header>

<div class="admin-layout">
    <aside id="admin-sidebar" class="admin-sidebar" aria-label="Admin navigation">
        <p class="admin-nav-label">Workspace</p>
        <a class="admin-nav-link<?= $activeNav === 'dashboard' ? ' is-active' : '' ?>" href="<?= e(url('admin/index.php')) ?>"<?= $activeNav === 'dashboard' ? ' aria-current="page"' : '' ?>>Dashboard</a>
        <a class="admin-nav-link<?= $activeNav === 'routes' ? ' is-active' : '' ?>" href="<?= e(url('admin/routes.php')) ?>"<?= $activeNav === 'routes' ? ' aria-current="page"' : '' ?>>Routes</a>
        <a class="admin-nav-link<?= $activeNav === 'trips' ? ' is-active' : '' ?>" href="<?= e(url('admin/trips.php')) ?>"<?= $activeNav === 'trips' ? ' aria-current="page"' : '' ?>>Trips</a>
        <a class="admin-nav-link<?= $activeNav === 'bookings' ? ' is-active' : '' ?>" href="<?= e(url('admin/bookings.php')) ?>"<?= $activeNav === 'bookings' ? ' aria-current="page"' : '' ?>>Bookings</a>
        <div class="admin-sidebar-foot">
            <strong>Bahirdar Terminal</strong><br>
            Manage routes, trips, and bookings.
        </div>
    </aside>

    <main id="main-content" class="admin-main">
        <div class="flash-container"><?php render_flashes(); ?></div>
<?php else: ?>
<body class="site-body">
<a class="skip-link" href="#main-content">Skip to content</a>
<header class="site-header">
    <div class="container header-inner">
        <a class="brand" href="<?= e(url('index.php')) ?>" aria-label="Menaheriya home">
            <span class="brand-mark" aria-hidden="true"><span></span></span>
            <span class="brand-text">
                <strong>Menaheriya</strong>
                <small>Bahirdar Terminal</small>
            </span>
        </a>

        <button class="nav-toggle" type="button" data-nav-toggle="primary-nav" aria-controls="primary-nav" aria-expanded="false">
            <span class="sr-only">Open navigation menu</span>
            <span></span><span></span><span></span>
        </button>

        <nav id="primary-nav" class="site-nav" aria-label="Main navigation">
            <a class="nav-link<?= $activeNav === 'home' ? ' is-active' : '' ?>" href="<?= e(url('index.php')) ?>"<?= $activeNav === 'home' ? ' aria-current="page"' : '' ?>>Home</a>
            <a class="nav-link<?= $activeNav === 'trips' ? ' is-active' : '' ?>" href="<?= e(url('trips.php')) ?>"<?= $activeNav === 'trips' ? ' aria-current="page"' : '' ?>>Trips</a>
            <a class="nav-link<?= $activeNav === 'bookings' ? ' is-active' : '' ?>" href="<?= e(url('my-bookings.php')) ?>"<?= $activeNav === 'bookings' ? ' aria-current="page"' : '' ?>>My bookings</a>
            <?php if (is_admin()): ?>
                <a class="nav-link<?= $activeNav === 'admin' ? ' is-active' : '' ?>" href="<?= e(url('admin/index.php')) ?>"<?= $activeNav === 'admin' ? ' aria-current="page"' : '' ?>>Admin panel</a>
            <?php endif; ?>

            <div class="nav-actions">
                <?php if (is_admin()): ?>
                    <span class="nav-user"><?= e(auth_user()['full_name'] ?? 'Admin') ?></span>
                    <form method="post" action="<?= e(url('admin/logout.php')) ?>" class="nav-logout">
                        <?= csrf_field() ?>
                        <button class="nav-link nav-button" type="submit">Log out</button>
                    </form>
                <?php else: ?>
                    <a class="nav-link" href="<?= e(url('admin/login.php')) ?>">Admin sign in</a>
                <?php endif; ?>
            </div>
        </nav>
    </div>
</header>

<main id="main-content" class="site-main">
    <div class="container flash-container"><?php render_flashes(); ?></div>
<?php endif; ?>
