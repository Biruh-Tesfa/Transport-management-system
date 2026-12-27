<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/bootstrap.php';

$db = db();
release_expired_bookings($db);

$routes = fetch_active_routes($db);
$routeIds = array_map('intval', array_column($routes, 'route_id'));
$today = date('Y-m-d');

$destination = trim((string) ($_GET['destination'] ?? 'all'));
if ($destination !== 'all') {
    if (!ctype_digit($destination) || !in_array((int) $destination, $routeIds, true)) {
        $destination = 'all';
    } else {
        $destination = (string) (int) $destination;
    }
}

$errors = [];
$dateInput = trim((string) ($_GET['date'] ?? $today));
if ($dateInput === '') {
    $dateInput = $today;
}

$parsedDate = DateTimeImmutable::createFromFormat('!Y-m-d', $dateInput);
if (!$parsedDate instanceof DateTimeImmutable || $parsedDate->format('Y-m-d') !== $dateInput) {
    $errors[] = 'Please choose a valid travel date.';
    $dateInput = $today;
}

$trips = $errors ? [] : fetch_available_trips($db, $dateInput, $destination);
$selectedRoute = null;
if ($destination !== 'all') {
    foreach ($routes as $route) {
        if ((int) $route['route_id'] === (int) $destination) {
            $selectedRoute = $route;
            break;
        }
    }
}

$tomorrow = date('Y-m-d', strtotime($dateInput . ' +1 day'));

$pageTitle = 'Search trips';
$activeNav = 'trips';
require __DIR__ . '/includes/header.php';
?>

<section class="page-head">
    <div class="container">
        <p class="eyebrow">Search</p>
        <h1>Available trips</h1>
        <p>Choose a destination and date to see available trips from Bahirdar.</p>
    </div>
</section>

<section class="section section-tight">
    <div class="container">
        <form class="filter-card" method="get" action="<?= e(url('trips.php')) ?>">
            <div class="field">
                <label for="destination">Destination</label>
                <select id="destination" name="destination" class="input">
                    <option value="all"<?= $destination === 'all' ? ' selected' : '' ?>>All destinations</option>
                    <?php foreach ($routes as $route): ?>
                        <option value="<?= e((int) $route['route_id']) ?>"<?= (string) $route['route_id'] === $destination ? ' selected' : '' ?>>
                            <?= e($route['destination_name']) ?>
                        </option>
                    <?php endforeach; ?>
                </select>
            </div>

            <div class="field">
                <label for="date">Travel date</label>
                <input id="date" type="date" name="date" class="input" value="<?= e($dateInput) ?>" min="<?= e($today) ?>" required>
            </div>

            <div class="filter-actions">
                <button class="btn btn-primary" type="submit">Search trips</button>
                <a class="btn btn-secondary" href="<?= e(url('trips.php')) ?>">Reset</a>
            </div>
        </form>

        <?php if ($errors): ?>
            <div class="alert alert-error" role="alert"><?= e($errors[0]) ?></div>
        <?php endif; ?>

        <div class="results-head">
            <div>
                <h2>
                    <?= $selectedRoute ? 'Bahirdar to ' . e($selectedRoute['destination_name']) : 'All destinations' ?>
                </h2>
                <p>
                    <?= e(format_date($dateInput)) ?> &middot;
                    <?= count($trips) ?> <?= count($trips) === 1 ? 'trip' : 'trips' ?> found
                </p>
            </div>
        </div>

        <?php if ($trips): ?>
            <div class="trip-grid">
                <?php foreach ($trips as $trip): ?>
                    <?php render_trip_card($trip); ?>
                <?php endforeach; ?>
            </div>
        <?php elseif (!$errors): ?>
            <div class="card empty-state">
                <h3>No trips found</h3>
                <p>No trips match this destination and date. Try another date.</p>
                <div class="empty-actions">
                    <a class="btn btn-primary" href="<?= e(url('trips.php?destination=' . rawurlencode($destination) . '&date=' . rawurlencode($tomorrow))) ?>">Try <?= e(format_date($tomorrow)) ?></a>
                    <a class="btn btn-secondary" href="<?= e(url('trips.php?destination=all&date=' . rawurlencode($dateInput))) ?>">All destinations</a>
                </div>
            </div>
        <?php endif; ?>
    </div>
</section>

</main>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
