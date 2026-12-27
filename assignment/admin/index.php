<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';
require_admin();

$db = db();
release_expired_bookings($db);

$activeRoutes = (int) $db->query('SELECT COUNT(*) FROM routes WHERE is_active = 1')->fetchColumn();

$availableTrips = (int) $db->query(
    "SELECT COUNT(*)
     FROM trips t
     JOIN routes r ON r.route_id = t.route_id
     WHERE r.is_active = 1
       AND t.status = 'ACTIVE'
       AND t.available_seats > 0
       AND TIMESTAMP(t.departure_date, t.departure_time) >= NOW()"
)->fetchColumn();

$confirmedBookings = (int) $db->query(
    "SELECT COUNT(*) FROM bookings WHERE status = 'CONFIRMED'"
)->fetchColumn();

$pendingHolds = (int) $db->query(
    "SELECT COUNT(*) FROM bookings WHERE status = 'PENDING_PAYMENT'"
)->fetchColumn();

$recentBookings = $db->query(
    'SELECT b.booking_ref, b.passenger_name, b.seats, b.total_amount, b.status, b.created_at,
            t.departure_date, t.departure_time, r.destination_name,
            p.status AS payment_status, p.bank, p.provider_reference
     FROM bookings b
     JOIN trips t ON t.trip_id = b.trip_id
     JOIN routes r ON r.route_id = t.route_id
     LEFT JOIN payments p ON p.booking_id = b.booking_id
     ORDER BY b.created_at DESC, b.booking_id DESC
     LIMIT 6'
)->fetchAll();

$layout = 'admin';
$activeNav = 'dashboard';
$pageTitle = 'Dashboard';
require dirname(__DIR__) . '/includes/header.php';
?>

<div class="admin-head">
    <div>
        <h1>Dashboard</h1>
        <p>Routes, trips, and bookings.</p>
    </div>
    <div class="admin-head-actions">
        <a class="btn btn-secondary btn-sm" href="<?= e(url('admin/routes.php')) ?>">Add route</a>
        <a class="btn btn-secondary btn-sm" href="<?= e(url('admin/trips.php')) ?>">Add trip</a>
        <a class="btn btn-primary btn-sm" href="<?= e(url('admin/bookings.php')) ?>">View bookings</a>
    </div>
</div>

<div class="stat-grid">
    <article class="stat-card">
        <span>Active routes</span>
        <strong><?= e($activeRoutes) ?></strong>
        <small>Routes visible to passengers</small>
    </article>
    <article class="stat-card">
        <span>Available trips</span>
        <strong><?= e($availableTrips) ?></strong>
        <small>Future trips with seats left</small>
    </article>
    <article class="stat-card">
        <span>Confirmed bookings</span>
        <strong><?= e($confirmedBookings) ?></strong>
        <small>Paid and verified bookings</small>
    </article>
</div>

<?php if ($pendingHolds > 0): ?>
    <div class="alert alert-info" role="status">
        <div><strong><?= e($pendingHolds) ?></strong> <?= $pendingHolds === 1 ? 'booking is' : 'bookings are' ?> waiting for payment. Seats are held for 15 minutes.</div>
    </div>
<?php endif; ?>

<div class="admin-grid">
    <section class="card">
        <div class="card-head">
            <div>
                <h2 class="card-title">Recent bookings</h2>
                <p class="card-sub">Latest bookings.</p>
            </div>
            <a class="text-link" href="<?= e(url('admin/bookings.php')) ?>">All bookings <span aria-hidden="true">&rarr;</span></a>
        </div>

        <?php if ($recentBookings): ?>
            <div class="table-wrap">
                <table class="data">
                    <thead>
                        <tr>
                            <th scope="col">Reference</th>
                            <th scope="col">Passenger</th>
                            <th scope="col">Trip</th>
                            <th scope="col">Seats</th>
                            <th scope="col">Total</th>
                            <th scope="col">Booking</th>
                            <th scope="col">Payment</th>
                            <th scope="col">Booked</th>
                        </tr>
                    </thead>
                    <tbody>
                        <?php foreach ($recentBookings as $booking): ?>
                            <?php $created = strtotime((string) $booking['created_at']); ?>
                            <tr>
                                <td><span class="cell-main mono"><?= e($booking['booking_ref']) ?></span></td>
                                <td><?= e($booking['passenger_name']) ?></td>
                                <td>
                                    <span class="cell-main"><?= e($booking['destination_name']) ?></span>
                                    <span class="cell-sub"><?= e(format_date($booking['departure_date'])) ?> &middot; <?= e(format_time($booking['departure_time'])) ?></span>
                                </td>
                                <td><?= e((int) $booking['seats']) ?></td>
                                <td><?= e(format_etb($booking['total_amount'])) ?></td>
                                <td><span class="<?= e(booking_status_class((string) $booking['status'])) ?>"><?= e(booking_status_label((string) $booking['status'])) ?></span></td>
                                <td>
                                    <?php if (!empty($booking['payment_status'])): ?>
                                        <span class="<?= e(payment_status_class((string) $booking['payment_status'])) ?>"><?= e(payment_status_label((string) $booking['payment_status'])) ?></span>
                                        <?php if (!empty($booking['bank'])): ?>
                                            <span class="cell-sub"><?= e(bank_label($booking['bank'] ?? null)) ?></span>
                                        <?php endif; ?>
                                    <?php else: ?>
                                        <span class="pill pill-muted">Not started</span>
                                    <?php endif; ?>
                                </td>
                                <td>
                                    <?= e($created !== false ? date('M j, Y', $created) : '-') ?>
                                    <span class="cell-sub"><?= e($created !== false ? date('g:i A', $created) : '') ?></span>
                                </td>
                            </tr>
                        <?php endforeach; ?>
                    </tbody>
                </table>
            </div>
        <?php else: ?>
            <div class="empty-state">
                <h3>No bookings yet</h3>
                <p>Bookings will appear here.</p>
            </div>
        <?php endif; ?>
    </section>

    <aside class="admin-side-stack">
        <section class="card">
            <div class="card-head">
                <div>
                    <h2 class="card-title">Quick actions</h2>
                    <p class="card-sub">Shortcuts.</p>
                </div>
            </div>
            <div class="quick-actions">
                <a class="quick-action" href="<?= e(url('admin/routes.php')) ?>">
                    <span><strong>Routes</strong><small>Add and edit routes</small></span>
                    <span aria-hidden="true">&rarr;</span>
                </a>
                <a class="quick-action" href="<?= e(url('admin/trips.php')) ?>">
                    <span><strong>Trips</strong><small>Add and edit trips</small></span>
                    <span aria-hidden="true">&rarr;</span>
                </a>
                <a class="quick-action" href="<?= e(url('admin/bookings.php')) ?>">
                    <span><strong>Bookings</strong><small>View and filter bookings</small></span>
                    <span aria-hidden="true">&rarr;</span>
                </a>
            </div>
        </section>

        <section class="card note-card">
            <h2 class="card-title">Seat holds</h2>
            <p>When a passenger books, seats are held for 15 minutes. If payment is not verified in time, the seats go back to the trip.</p>
        </section>
    </aside>
</div>

    </main>
</div>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
