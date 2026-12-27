<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/bootstrap.php';

$db = db();
release_expired_bookings($db);

$routes = fetch_active_routes($db);
$availableTrips = fetch_available_trips($db, null, 'all', 6);
$today = date('Y-m-d');

$pageTitle = 'Book bus tickets from Bahirdar';
$activeNav = 'home';
require __DIR__ . '/includes/header.php';
?>

<section class="hero">
    <div class="hero-pattern" aria-hidden="true"></div>
    <div class="container hero-inner">
        <p class="eyebrow">Bahirdar terminal</p>
        <h1>Find a bus from Bahirdar</h1>
        <p class="lede">Search available trips, book a seat, and pay with Telebirr or CBE.</p>

        <form class="search-card" action="<?= e(url('trips.php')) ?>" method="get" role="search">
            <label class="search-field">
                <span class="search-label">From</span>
                <span class="search-static">Bahirdar Terminal</span>
            </label>

            <label class="search-field">
                <span class="search-label">Destination</span>
                <select name="destination" class="search-control">
                    <option value="all">All destinations</option>
                    <?php foreach ($routes as $route): ?>
                        <option value="<?= e((int) $route['route_id']) ?>"><?= e($route['destination_name']) ?></option>
                    <?php endforeach; ?>
                </select>
            </label>

            <label class="search-field">
                <span class="search-label">Travel date</span>
                <input type="date" name="date" class="search-control" value="<?= e($today) ?>" min="<?= e($today) ?>" required>
            </label>

            <div class="search-submit">
                <button class="btn btn-primary btn-search" type="submit">Search trips</button>
            </div>
        </form>
    </div>
</section>

<section class="section">
    <div class="container">
        <div class="section-head">
            <div>
                <p class="eyebrow">Trips</p>
                <h2>Available trips</h2>
                <p>Trips with seats left.</p>
            </div>
            <a class="text-link" href="<?= e(url('trips.php?destination=all&date=' . rawurlencode($today))) ?>">Search trips <span aria-hidden="true">&rarr;</span></a>
        </div>

        <?php if ($availableTrips): ?>
            <div class="trip-grid">
                <?php foreach ($availableTrips as $trip): ?>
                    <?php render_trip_card($trip); ?>
                <?php endforeach; ?>
            </div>
        <?php else: ?>
            <div class="card empty-state">
                <h3>No trips available</h3>
                <p>Check again later or try another date.</p>
            </div>
        <?php endif; ?>
    </div>
</section>

<section class="section section-alt">
    <div class="container">
        <div class="section-head">
            <div>
                <p class="eyebrow">Routes</p>
                <h2>Destinations from Bahirdar</h2>
                <p>Fares are per seat.</p>
            </div>
        </div>

        <?php if ($routes): ?>
            <div class="route-grid">
                <?php foreach ($routes as $route): ?>
                    <a class="route-card" href="<?= e(url('trips.php?destination=' . (int) $route['route_id'] . '&date=' . rawurlencode($today))) ?>">
                        <div class="route-card-top">
                            <span class="route-dot" aria-hidden="true"></span>
                            <span class="route-arrow" aria-hidden="true">&rarr;</span>
                        </div>
                        <h3><?= e($route['destination_name']) ?></h3>
                        <p><?= e((int) $route['distance_km']) ?> km from Bahirdar</p>
                        <div class="route-fares">
                            <span>Bus <strong><?= e(format_etb($route['bus_fare'])) ?></strong></span>
                            <span>Minibus <strong><?= e(format_etb($route['minibus_fare'])) ?></strong></span>
                        </div>
                    </a>
                <?php endforeach; ?>
            </div>
        <?php else: ?>
            <div class="card empty-state">
                <h3>No routes yet</h3>
                <p>Routes can be added from the admin dashboard.</p>
            </div>
        <?php endif; ?>
    </div>
</section>

<section class="section">
    <div class="container">
        <div class="section-head">
            <div>
                <p class="eyebrow">Steps</p>
                <h2>How to book</h2>
                <p>Booking takes three steps.</p>
            </div>
        </div>

        <div class="steps-grid">
            <article class="step-card">
                <span class="step-number">1</span>
                <h3>Find a trip</h3>
                <p>Choose a destination and date to see departure times, fares, and seats left.</p>
            </article>
            <article class="step-card">
                <span class="step-number">2</span>
                <h3>Book a seat</h3>
                <p>Enter passenger details and reserve up to 6 seats. Seats are held for 15 minutes.</p>
            </article>
            <article class="step-card">
                <span class="step-number">3</span>
                <h3>Pay and verify</h3>
                <p>Send the fare by Telebirr or CBE, then enter the transaction reference for Check.et verification.</p>
            </article>
        </div>
    </div>
</section>

</main>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
