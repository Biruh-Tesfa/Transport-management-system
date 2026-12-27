<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/bootstrap.php';

$db = db();
release_expired_bookings($db);

$lookupError = '';
$lookupRef = trim((string) ($_GET['ref'] ?? ''));
$lookupPhone = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();

    $lookupRef = trim((string) ($_POST['booking_ref'] ?? ''));
    $lookupPhone = trim((string) ($_POST['phone'] ?? ''));

    if ($lookupRef === '' || $lookupPhone === '') {
        $lookupError = 'Enter the booking reference and the phone number used to book.';
    } else {
        $found = find_booking($db, $lookupRef);
        if (!$found || !booking_phone_matches($found, $lookupPhone)) {
            $lookupError = 'No booking matches that reference and phone number.';
        } else {
            remember_guest_booking((string) $found['booking_ref']);
            flash('success', 'Booking found.');
            redirect('my-bookings.php');
        }
    }
}

$refs = guest_booking_refs();
$bookings = [];
if ($refs) {
    $placeholders = implode(', ', array_fill(0, count($refs), '?'));
    $statement = $db->prepare(
        "SELECT b.*, t.departure_date, t.departure_time, t.vehicle_plate, t.vehicle_type,
                t.status AS trip_status, r.destination_name,
                p.bank, p.provider_reference, p.status AS payment_status, p.verified_at,
                p.amount AS payment_amount, p.gateway_amount
         FROM bookings b
         JOIN trips t ON t.trip_id = b.trip_id
         JOIN routes r ON r.route_id = t.route_id
         LEFT JOIN payments p ON p.booking_id = b.booking_id
         WHERE b.booking_ref IN ({$placeholders})
         ORDER BY b.created_at DESC, b.booking_id DESC"
    );
    $statement->execute($refs);
    $bookings = $statement->fetchAll();
}

$pageTitle = 'My bookings';
$activeNav = 'bookings';
require __DIR__ . '/includes/header.php';
?>

<section class="page-head">
    <div class="container">
        <p class="eyebrow">Bookings</p>
        <h1>My bookings</h1>
        <p>Bookings created or found in this browser are listed here. No account is needed.</p>
    </div>
</section>

<section class="section section-tight">
    <div class="container">
        <section class="card mb-20" id="find-booking">
            <div class="card-head">
                <div>
                    <h2 class="card-title">Find a booking</h2>
                    <p class="card-sub">Use the booking reference and phone number to open a booking on any device.</p>
                </div>
            </div>
            <div class="card-body">
                <?php if ($lookupError !== ''): ?>
                    <div class="alert alert-error" role="alert"><?= e($lookupError) ?></div>
                <?php endif; ?>

                <form method="post" action="<?= e(url('my-bookings.php')) ?>#find-booking" class="form-grid cols-2">
                    <?= csrf_field() ?>
                    <div class="field">
                        <label for="booking_ref">Booking reference</label>
                        <input id="booking_ref" name="booking_ref" type="text" class="input" value="<?= e($lookupRef) ?>" placeholder="e.g. BDR-7VB5QOF" autocomplete="off" maxlength="30" required>
                    </div>
                    <div class="field">
                        <label for="lookup_phone">Phone number</label>
                        <input id="lookup_phone" name="phone" type="tel" class="input" value="<?= e($lookupPhone) ?>" placeholder="09xxxxxxxx" autocomplete="tel" required>
                    </div>
                    <div class="form-actions span-2">
                        <button class="btn btn-primary" type="submit">Find booking</button>
                    </div>
                </form>
            </div>
        </section>

        <?php if (!$bookings): ?>
            <div class="card empty-state">
                <h3>No bookings in this browser</h3>
                <p>Book a trip, or find an existing booking with its reference and phone number.</p>
                <div class="empty-actions">
                    <a class="btn btn-primary" href="<?= e(url('trips.php')) ?>">Browse trips</a>
                </div>
            </div>
        <?php else: ?>
            <div class="booking-list">
                <?php foreach ($bookings as $booking): ?>
                    <?php
                    $status = (string) $booking['status'];
                    $paymentStatus = (string) ($booking['payment_status'] ?? 'PENDING');
                    $expiresAt = !empty($booking['expires_at']) ? strtotime((string) $booking['expires_at']) : false;
                    ?>
                    <article class="booking-card">
                        <div class="booking-card-head">
                            <div>
                                <p class="booking-ref"><?= e($booking['booking_ref']) ?></p>
                                <p class="booking-created">
                                    Booked <?= e(format_date(date('Y-m-d', strtotime((string) $booking['created_at'])))) ?>
                                    at <?= e(date('g:i A', strtotime((string) $booking['created_at']))) ?>
                                </p>
                            </div>
                            <span class="<?= e(booking_status_class($status)) ?>"><?= e(booking_status_label($status)) ?></span>
                        </div>

                        <div class="booking-card-body">
                            <div class="booking-route">
                                <h2>Bahirdar <span aria-hidden="true">&rarr;</span> <?= e($booking['destination_name']) ?></h2>
                                <p>
                                    <?= e(format_date($booking['departure_date'])) ?> at <?= e(format_time($booking['departure_time'])) ?>
                                    &middot; <?= e(ucfirst(strtolower((string) $booking['vehicle_type']))) ?> <?= e($booking['vehicle_plate']) ?>
                                </p>
                                <p class="booking-passenger">Passenger: <strong><?= e($booking['passenger_name']) ?></strong> &middot; <?= e($booking['phone']) ?></p>
                            </div>

                            <dl class="booking-facts">
                                <div>
                                    <dt>Seats</dt>
                                    <dd><?= e((int) $booking['seats']) ?></dd>
                                </div>
                                <div>
                                    <dt>Total</dt>
                                    <dd><?= e(format_etb($booking['total_amount'])) ?></dd>
                                </div>
                                <div>
                                    <dt>Payment</dt>
                                    <dd>
                                        <span class="<?= e(payment_status_class($paymentStatus)) ?>"><?= e(payment_status_label($paymentStatus)) ?></span>
                                        <?php if (!empty($booking['provider_reference'])): ?>
                                            <small><?= e(bank_label($booking['bank'] ?? null)) ?> &middot; <?= e($booking['provider_reference']) ?></small>
                                        <?php endif; ?>
                                    </dd>
                                </div>
                            </dl>
                        </div>

                        <div class="booking-card-foot">
                            <div class="booking-status-note">
                                <?php if ($status === 'CONFIRMED'): ?>
                                    <span>Confirmed. Show this booking reference at Bahirdar terminal before departure.</span>
                                <?php elseif ($status === 'PENDING_PAYMENT'): ?>
                                    <span>
                                        Seats are held
                                        <?php if ($expiresAt !== false): ?>
                                            until <?= e(date('g:i A', $expiresAt)) ?> (<span class="hold-inline" data-expires-at="<?= e(date('c', $expiresAt)) ?>" data-server-now="<?= e((string) time()) ?>"><?= e(date('M j, g:i A', $expiresAt)) ?></span>)
                                        <?php endif; ?>.
                                        If payment is not completed, the seats are released.
                                    </span>
                                <?php else: ?>
                                    <span>The payment failed or the hold expired, so the seats were released.</span>
                                <?php endif; ?>
                            </div>

                            <div class="booking-actions">
                                <?php if ($status === 'PENDING_PAYMENT'): ?>
                                    <a class="btn btn-primary btn-sm" href="<?= e(url('pay.php?ref=' . rawurlencode((string) $booking['booking_ref']))) ?>">Complete payment</a>
                                <?php elseif ($status === 'CONFIRMED'): ?>
                                    <a class="btn btn-secondary btn-sm" href="<?= e(url('pay.php?ref=' . rawurlencode((string) $booking['booking_ref']))) ?>">View receipt</a>
                                <?php else: ?>
                                    <a class="btn btn-secondary btn-sm" href="<?= e(url('trips.php')) ?>">Book again</a>
                                <?php endif; ?>
                            </div>
                        </div>
                    </article>
                <?php endforeach; ?>
            </div>
        <?php endif; ?>
    </div>
</section>

</main>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
