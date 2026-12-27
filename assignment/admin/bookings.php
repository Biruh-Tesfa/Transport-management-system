<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';
require_admin();

$db = db();
release_expired_bookings($db);

$allowedBookingStatuses = ['', 'PENDING_PAYMENT', 'CONFIRMED', 'PAYMENT_FAILED'];
$allowedPaymentStatuses = ['', 'PENDING', 'SUCCESS', 'FAILED'];

$tripId = (int) ($_GET['trip_id'] ?? 0);
$bookingStatus = trim((string) ($_GET['booking_status'] ?? ''));
if (!in_array($bookingStatus, $allowedBookingStatuses, true)) {
    $bookingStatus = '';
}

$paymentStatus = trim((string) ($_GET['payment_status'] ?? ''));
if (!in_array($paymentStatus, $allowedPaymentStatuses, true)) {
    $paymentStatus = '';
}

$q = trim((string) ($_GET['q'] ?? ''));
if (function_exists('mb_substr')) {
    $q = mb_substr($q, 0, 80, 'UTF-8');
} elseif (strlen($q) > 80) {
    $q = substr($q, 0, 80);
}

$trips = $db->query(
    'SELECT t.trip_id, t.departure_date, t.departure_time, r.destination_name
     FROM trips t
     JOIN routes r ON r.route_id = t.route_id
     ORDER BY t.departure_date DESC, t.departure_time DESC, t.trip_id DESC'
)->fetchAll();

$where = ['1 = 1'];
$params = [];

if ($tripId > 0) {
    $where[] = 'b.trip_id = ?';
    $params[] = $tripId;
}

if ($bookingStatus !== '') {
    $where[] = 'b.status = ?';
    $params[] = $bookingStatus;
}

if ($paymentStatus !== '') {
    $where[] = 'p.status = ?';
    $params[] = $paymentStatus;
}

if ($q !== '') {
    $escaped = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q);
    $like = '%' . $escaped . '%';
    $where[] = '(b.booking_ref LIKE ? OR b.passenger_name LIKE ? OR b.phone LIKE ?)';
    $params[] = $like;
    $params[] = $like;
    $params[] = $like;
}

$sql = 'SELECT b.*, t.departure_date, t.departure_time,
               t.vehicle_plate, t.vehicle_type, t.status AS trip_status, r.destination_name,
               p.bank, p.provider_reference, p.payer_name, p.status AS payment_status,
               p.verified_at, p.gateway_amount, p.tx_ref
        FROM bookings b
        JOIN trips t ON t.trip_id = b.trip_id
        JOIN routes r ON r.route_id = t.route_id
        LEFT JOIN payments p ON p.booking_id = b.booking_id
        WHERE ' . implode(' AND ', $where) . '
        ORDER BY b.created_at DESC, b.booking_id DESC';

$statement = $db->prepare($sql);
$statement->execute($params);
$bookings = $statement->fetchAll();

$filtersActive = $tripId > 0 || $bookingStatus !== '' || $paymentStatus !== '' || $q !== '';

$layout = 'admin';
$activeNav = 'bookings';
$pageTitle = 'Bookings';
require dirname(__DIR__) . '/includes/header.php';
?>

<div class="admin-head">
    <div>
        <h1>Bookings</h1>
        <p>All passenger bookings and payment status. Unpaid bookings are held for 15 minutes.</p>
    </div>
</div>

<section class="card filter-panel">
    <form method="get" action="<?= e(url('admin/bookings.php')) ?>" class="admin-filter">
        <div class="field">
            <label for="filter-trip">Trip</label>
            <select id="filter-trip" name="trip_id" class="input">
                <option value="0">All trips</option>
                <?php foreach ($trips as $trip): ?>
                    <option value="<?= e((int) $trip['trip_id']) ?>"<?= (int) $trip['trip_id'] === $tripId ? ' selected' : '' ?>>
                        Bahirdar &rarr; <?= e($trip['destination_name']) ?> - <?= e(format_date($trip['departure_date'])) ?> <?= e(format_time($trip['departure_time'])) ?>
                    </option>
                <?php endforeach; ?>
            </select>
        </div>

        <div class="field">
            <label for="filter-booking-status">Booking status</label>
            <select id="filter-booking-status" name="booking_status" class="input">
                <option value="">All booking statuses</option>
                <option value="PENDING_PAYMENT"<?= $bookingStatus === 'PENDING_PAYMENT' ? ' selected' : '' ?>>Pending payment</option>
                <option value="CONFIRMED"<?= $bookingStatus === 'CONFIRMED' ? ' selected' : '' ?>>Confirmed</option>
                <option value="PAYMENT_FAILED"<?= $bookingStatus === 'PAYMENT_FAILED' ? ' selected' : '' ?>>Payment failed</option>
            </select>
        </div>

        <div class="field">
            <label for="filter-payment-status">Payment status</label>
            <select id="filter-payment-status" name="payment_status" class="input">
                <option value="">All payment statuses</option>
                <option value="PENDING"<?= $paymentStatus === 'PENDING' ? ' selected' : '' ?>>Pending</option>
                <option value="SUCCESS"<?= $paymentStatus === 'SUCCESS' ? ' selected' : '' ?>>Success</option>
                <option value="FAILED"<?= $paymentStatus === 'FAILED' ? ' selected' : '' ?>>Failed</option>
            </select>
        </div>

        <div class="field">
            <label for="filter-q">Passenger or reference</label>
            <input id="filter-q" name="q" type="search" class="input" value="<?= e($q) ?>" placeholder="Name, phone, or BDR-..." maxlength="80">
        </div>

        <div class="filter-actions">
            <button class="btn btn-primary" type="submit">Apply filters</button>
            <?php if ($filtersActive): ?>
                <a class="btn btn-secondary" href="<?= e(url('admin/bookings.php')) ?>">Reset</a>
            <?php endif; ?>
        </div>
    </form>
</section>

<section class="card mt-20">
    <div class="card-head">
        <div>
            <h2 class="card-title">Booking records</h2>
            <p class="card-sub"><?= count($bookings) ?> <?= count($bookings) === 1 ? 'booking' : 'bookings' ?> found<?= $filtersActive ? ' with the selected filters' : '' ?>.</p>
        </div>
    </div>

    <?php if ($bookings): ?>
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
                    <?php foreach ($bookings as $booking): ?>
                        <?php $created = strtotime((string) $booking['created_at']); ?>
                        <tr>
                            <td>
                                <span class="cell-main mono"><?= e($booking['booking_ref']) ?></span>
                                <span class="cell-sub"><?= e($booking['tx_ref']) ?></span>
                            </td>
                            <td>
                                <span class="cell-main"><?= e($booking['passenger_name']) ?></span>
                                <span class="cell-sub"><?= e($booking['phone']) ?></span>
                            </td>
                            <td>
                                <span class="cell-main">Bahirdar &rarr; <?= e($booking['destination_name']) ?></span>
                                <span class="cell-sub"><?= e(format_date($booking['departure_date'])) ?> &middot; <?= e(format_time($booking['departure_time'])) ?> &middot; <?= e($booking['vehicle_plate']) ?></span>
                            </td>
                            <td><?= e((int) $booking['seats']) ?></td>
                            <td><?= e(format_etb($booking['total_amount'])) ?></td>
                            <td>
                                <span class="<?= e(booking_status_class((string) $booking['status'])) ?>"><?= e(booking_status_label((string) $booking['status'])) ?></span>
                                <?php if ($booking['status'] === 'PENDING_PAYMENT' && !empty($booking['expires_at'])): ?>
                                    <span class="cell-sub">Hold ends <?= e(date('M j, g:i A', strtotime((string) $booking['expires_at']))) ?></span>
                                <?php endif; ?>
                            </td>
                            <td>
                                <?php if (!empty($booking['payment_status'])): ?>
                                    <span class="<?= e(payment_status_class((string) $booking['payment_status'])) ?>"><?= e(payment_status_label((string) $booking['payment_status'])) ?></span>
                                    <?php if (!empty($booking['provider_reference'])): ?>
                                        <span class="cell-sub"><?= e(bank_label($booking['bank'] ?? null)) ?> &middot; <?= e($booking['provider_reference']) ?></span>
                                    <?php elseif (!empty($booking['bank'])): ?>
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
            <h3>No bookings match these filters</h3>
            <p><?= $filtersActive ? 'Try clearing a filter or searching for a different passenger or reference.' : 'Passenger bookings will appear here after seats are reserved.' ?></p>
            <?php if ($filtersActive): ?>
                <div class="empty-actions">
                    <a class="btn btn-secondary" href="<?= e(url('admin/bookings.php')) ?>">Clear filters</a>
                </div>
            <?php endif; ?>
        </div>
    <?php endif; ?>
</section>

    </main>
</div>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
