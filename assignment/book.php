<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/bootstrap.php';

$db = db();
release_expired_bookings($db);

$tripId = (int) ($_POST['trip_id'] ?? $_GET['trip_id'] ?? 0);
$trip = $tripId > 0 ? find_trip($db, $tripId) : null;

$errors = [];
$form = [
    'passenger_name' => '',
    'phone' => '',
    'seats' => '1',
];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();

    $form['passenger_name'] = trim((string) ($_POST['passenger_name'] ?? ''));
    $form['phone'] = trim((string) ($_POST['phone'] ?? ''));
    $form['seats'] = trim((string) ($_POST['seats'] ?? '1'));

    if (strlen($form['passenger_name']) < 2 || strlen($form['passenger_name']) > 120) {
        $errors['passenger_name'] = 'Enter the passenger name (2 to 120 characters).';
    }

    if (preg_match('/^(?:\+251|251|0)?9\d{8}$/', $form['phone']) !== 1) {
        $errors['phone'] = 'Enter a valid Ethiopian mobile number, for example 09xxxxxxxx.';
    }

    $seats = filter_var($form['seats'], FILTER_VALIDATE_INT, [
        'options' => ['min_range' => 1, 'max_range' => 6],
    ]);
    if ($seats === false) {
        $errors['seats'] = 'Choose between 1 and 6 seats.';
    }

    if (!$trip) {
        $errors['general'] = 'The selected trip could not be found. Please choose a departure from the trips page.';
    } elseif (!is_trip_bookable($trip)) {
        $errors['general'] = ((int) $trip['available_seats'] <= 0 || $trip['status'] === 'FULL')
            ? 'This trip is fully booked. Please choose another departure.'
            : 'This trip is not open for booking.';
    } elseif ($seats !== false && $seats > (int) $trip['available_seats']) {
        $errors['seats'] = 'Only ' . (int) $trip['available_seats'] . ' seats are available on this trip.';
    }

    if (!$errors && $seats !== false) {
        $holdMinutes = 15;

        $db->beginTransaction();
        try {
            $lock = $db->prepare(
                "SELECT t.*, r.destination_name, r.is_active AS route_active,
                        (TIMESTAMP(t.departure_date, t.departure_time) > NOW()) AS is_future
                 FROM trips t
                 JOIN routes r ON r.route_id = t.route_id
                 WHERE t.trip_id = ?
                 FOR UPDATE"
            );
            $lock->execute([$tripId]);
            $locked = $lock->fetch();

            if (!$locked) {
                throw new DomainException('This trip no longer exists.');
            }
            if ((int) $locked['route_active'] !== 1) {
                throw new DomainException('This route is not currently active.');
            }
            if ((int) $locked['is_future'] !== 1) {
                throw new DomainException('This trip has already departed.');
            }
            if ($locked['status'] !== 'ACTIVE' || (int) $locked['available_seats'] < $seats) {
                throw new DomainException('Sorry, those seats are no longer available. Please choose another trip or fewer seats.');
            }

            $total = round((float) $locked['fare_etb'] * $seats, 2);

            $remainingSeats = (int) $locked['available_seats'] - $seats;
            $nextStatus = $remainingSeats === 0 ? 'FULL' : 'ACTIVE';

            $reserve = $db->prepare(
                "UPDATE trips
                 SET available_seats = ?,
                     status = ?,
                     updated_at = NOW()
                 WHERE trip_id = ? AND status = 'ACTIVE' AND available_seats >= ?"
            );
            $reserve->execute([$remainingSeats, $nextStatus, $tripId, $seats]);
            if ($reserve->rowCount() !== 1) {
                throw new DomainException('Sorry, those seats are no longer available. Please try again.');
            }

            $bookingRef = make_booking_ref();
            $txRef = make_tx_ref();

            $insertBooking = $db->prepare(
                "INSERT INTO bookings
                    (booking_ref, trip_id, passenger_name, phone, seats, total_amount, status, expires_at, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', DATE_ADD(NOW(), INTERVAL {$holdMinutes} MINUTE), NOW(), NOW())"
            );
            $insertBooking->execute([
                $bookingRef,
                $tripId,
                $form['passenger_name'],
                $form['phone'],
                $seats,
                $total,
            ]);
            $bookingId = (int) $db->lastInsertId();

            $insertPayment = $db->prepare(
                "INSERT INTO payments (booking_id, provider, tx_ref, amount, status, created_at, updated_at)
                 VALUES (?, 'CHECK_ET', ?, ?, 'PENDING', NOW(), NOW())"
            );
            $insertPayment->execute([$bookingId, $txRef, $total]);

            $db->commit();
            remember_guest_booking($bookingRef);

            flash('success', 'Your seats are reserved. Complete payment before the hold expires.');
            redirect('pay.php?ref=' . rawurlencode($bookingRef));
        } catch (DomainException $error) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            $errors['general'] = $error->getMessage();
            $trip = find_trip($db, $tripId);
        } catch (Throwable $error) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Booking creation failed: ' . $error->getMessage());
            $errors['general'] = 'We could not reserve those seats right now. Please try again.';
            $trip = find_trip($db, $tripId);
        }
    }
}

if (!$trip && !$errors) {
    $errors['general'] = 'The selected trip could not be found. Please choose a departure from the trips page.';
} elseif ($trip && !is_trip_bookable($trip) && !$errors) {
    $errors['general'] = ((int) $trip['available_seats'] <= 0 || $trip['status'] === 'FULL')
        ? 'This trip is fully booked. Please choose another departure.'
        : 'This trip is not open for booking.';
}

$bookable = $trip !== null && is_trip_bookable($trip);
$maxSeats = $bookable ? min(6, (int) $trip['available_seats']) : 0;
$previewSeats = max(1, (int) $form['seats']);
if ($maxSeats > 0) {
    $previewSeats = min($previewSeats, $maxSeats);
}

$pageTitle = 'Reserve seats';
$activeNav = 'trips';
require __DIR__ . '/includes/header.php';
?>

<section class="page-head">
    <div class="container">
        <p class="eyebrow">Booking</p>
        <h1>Book seats</h1>
        <p>Enter passenger details, then pay on the next page.</p>
    </div>
</section>

<section class="section section-tight">
    <div class="container">
        <?php if ($errors): ?>
            <div class="alert alert-error" role="alert">
                <div>
                    <strong>We could not continue:</strong>
                    <ul class="error-list">
                        <?php foreach ($errors as $message): ?>
                            <li><?= e($message) ?></li>
                        <?php endforeach; ?>
                    </ul>
                </div>
            </div>
        <?php endif; ?>

        <?php if ($bookable && $trip): ?>
            <div class="booking-layout">
                <aside class="summary-card">
                    <div class="summary-motif" aria-hidden="true"></div>
                    <p class="summary-label">Trip summary</p>
                    <h2>Bahirdar <span aria-hidden="true">&rarr;</span> <?= e($trip['destination_name']) ?></h2>
                    <p class="summary-meta"><?= e((int) $trip['distance_km']) ?> km from Bahirdar</p>

                    <dl class="summary-list">
                        <div>
                            <dt>Departure</dt>
                            <dd><?= e(format_time($trip['departure_time'])) ?><small><?= e(format_date($trip['departure_date'])) ?> &middot; <?= e(trip_period($trip['departure_time'])) ?></small></dd>
                        </div>
                        <div>
                            <dt>Vehicle</dt>
                            <dd><?= e(ucfirst(strtolower((string) $trip['vehicle_type']))) ?><small><?= e($trip['vehicle_plate']) ?></small></dd>
                        </div>
                        <div>
                            <dt>Fare per seat</dt>
                            <dd><?= e(format_etb($trip['fare_etb'])) ?><small>Pay via Telebirr or CBE</small></dd>
                        </div>
                        <div>
                            <dt>Available seats</dt>
                            <dd><?= e((int) $trip['available_seats']) ?> <small>of <?= e((int) $trip['total_seats']) ?> seats</small></dd>
                        </div>
                    </dl>

                    <p class="summary-note">Seats are held for 15 minutes. Unpaid bookings are released.</p>
                </aside>

                <section class="panel">
                    <h2 class="panel-title">Passenger details</h2>
                    <p class="panel-sub">Enter the passenger's name and phone number.</p>

                    <form method="post" action="<?= e(url('book.php')) ?>" class="form-grid" data-booking-form data-fare="<?= e((string) $trip['fare_etb']) ?>" data-max-seats="<?= e($maxSeats) ?>">
                        <?= csrf_field() ?>
                        <input type="hidden" name="trip_id" value="<?= e((int) $trip['trip_id']) ?>">

                        <div class="field">
                            <label for="passenger_name">Passenger full name</label>
                            <input id="passenger_name" name="passenger_name" type="text" class="input" value="<?= e($form['passenger_name']) ?>" autocomplete="name" minlength="2" maxlength="120" required>
                        </div>

                        <div class="field">
                            <label for="phone">Phone number</label>
                            <input id="phone" name="phone" type="tel" class="input" value="<?= e($form['phone']) ?>" autocomplete="tel" pattern="(?:\+251|251|0)?9[0-9]{8}" required>
                            <span class="hint">Phone number for this booking.</span>
                        </div>

                        <div class="booking-row">
                            <div class="field">
                                <label for="seats">Number of seats</label>
                                <input id="seats" name="seats" type="number" class="input" value="<?= e($form['seats']) ?>" min="1" max="<?= e($maxSeats) ?>" step="1" inputmode="numeric" required>
                                <span class="hint">Up to 6 seats.</span>
                            </div>

                            <div class="fare-preview" aria-live="polite">
                                <span>Total to pay</span>
                                <strong data-total-output><?= e(format_etb((float) $trip['fare_etb'] * $previewSeats)) ?></strong>
                                <small><?= e(format_etb($trip['fare_etb'])) ?> &times; seats</small>
                            </div>
                        </div>

                        <p class="field-error" data-booking-error role="alert"></p>

                        <button class="btn btn-primary btn-block" type="submit">Reserve seats and continue</button>
                        <p class="hint center">Choose Telebirr or CBE on the payment page.</p>
                    </form>
                </section>
            </div>
        <?php else: ?>
            <div class="card empty-state">
                <h3>Trip not available</h3>
                <p>This trip may be full, cancelled, or already departed.</p>
                <div class="empty-actions">
                    <a class="btn btn-primary" href="<?= e(url('trips.php')) ?>">Search trips</a>
                </div>
            </div>
        <?php endif; ?>
    </div>
</section>

</main>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
