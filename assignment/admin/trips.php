<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';
require_admin();

$db = db();
release_expired_bookings($db);
$errors = [];

$routes = $db->query('SELECT * FROM routes ORDER BY destination_name ASC')->fetchAll();
$routeMap = [];
foreach ($routes as $route) {
    $routeMap[(int) $route['route_id']] = $route;
}

$form = [
    'trip_id' => 0,
    'route_id' => '',
    'departure_date' => date('Y-m-d'),
    'departure_time' => '08:00',
    'vehicle_plate' => '',
    'vehicle_type' => 'BUS',
    'total_seats' => '45',
    'fare_etb' => '',
    'status' => 'ACTIVE',
];

$editingBooked = 0;
$editId = (int) ($_GET['edit'] ?? 0);
if ($editId > 0) {
    $statement = $db->prepare('SELECT * FROM trips WHERE trip_id = ?');
    $statement->execute([$editId]);
    $trip = $statement->fetch();
    if (!$trip) {
        flash('error', 'That trip could not be found.');
        redirect('admin/trips.php');
    }
    $form = $trip;

    $held = $db->prepare(
        "SELECT COALESCE(SUM(seats), 0) FROM bookings
         WHERE trip_id = ? AND status IN ('CONFIRMED', 'PENDING_PAYMENT')"
    );
    $held->execute([$editId]);
    $editingBooked = (int) $held->fetchColumn();
}

$normalizeStatus = static function (string $status, int $availableSeats): string {
    if ($status === 'ACTIVE' && $availableSeats <= 0) {
        return 'FULL';
    }
    if ($status === 'FULL' && $availableSeats > 0) {
        return 'ACTIVE';
    }
    return $status;
};

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    $action = (string) ($_POST['action'] ?? 'save');

    if ($action === 'delete') {
        $tripId = (int) ($_POST['trip_id'] ?? 0);
        $bookingCount = $db->prepare('SELECT COUNT(*) FROM bookings WHERE trip_id = ?');
        $bookingCount->execute([$tripId]);

        if ((int) $bookingCount->fetchColumn() > 0) {
            flash('error', 'This trip has bookings and cannot be deleted. Set its status to Cancelled instead.');
        } else {
            $delete = $db->prepare('DELETE FROM trips WHERE trip_id = ?');
            $delete->execute([$tripId]);
            flash('success', $delete->rowCount() > 0 ? 'Trip deleted.' : 'Trip was not found.');
        }

        redirect('admin/trips.php');
    }

    $tripId = (int) ($_POST['trip_id'] ?? 0);
    $form = [
        'trip_id' => $tripId,
        'route_id' => trim((string) ($_POST['route_id'] ?? '')),
        'departure_date' => trim((string) ($_POST['departure_date'] ?? '')),
        'departure_time' => trim((string) ($_POST['departure_time'] ?? '')),
        'vehicle_plate' => strtoupper(trim((string) ($_POST['vehicle_plate'] ?? ''))),
        'vehicle_type' => strtoupper(trim((string) ($_POST['vehicle_type'] ?? ''))),
        'total_seats' => trim((string) ($_POST['total_seats'] ?? '')),
        'fare_etb' => trim((string) ($_POST['fare_etb'] ?? '')),
        'status' => strtoupper(trim((string) ($_POST['status'] ?? 'ACTIVE'))),
    ];

    $routeId = (int) $form['route_id'];
    if ($routeId <= 0 || !isset($routeMap[$routeId])) {
        $errors['route_id'] = 'Choose a route for this trip.';
    }

    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $form['departure_date']);
    if (!$date instanceof DateTimeImmutable || $date->format('Y-m-d') !== $form['departure_date']) {
        $errors['departure_date'] = 'Choose a valid departure date.';
    }

    if (preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/', $form['departure_time']) !== 1) {
        $errors['departure_time'] = 'Choose a valid departure time.';
    } else {
        $form['departure_time'] = strlen($form['departure_time']) === 5
            ? $form['departure_time'] . ':00'
            : $form['departure_time'];
    }

    if (!isset($errors['departure_date'], $errors['departure_time'])) {
        $departure = strtotime($form['departure_date'] . ' ' . $form['departure_time']);
        if ($departure === false || $departure <= time()) {
            $errors['departure_time'] = 'Choose a departure date and time in the future.';
        }
    }

    $plateLength = strlen($form['vehicle_plate']);
    if ($plateLength < 3 || $plateLength > 20 || preg_match('/^[A-Z0-9][A-Z0-9 -]*$/', $form['vehicle_plate']) !== 1) {
        $errors['vehicle_plate'] = 'Enter a vehicle plate between 3 and 20 characters using letters, numbers, spaces, or dashes.';
    }

    if (!in_array($form['vehicle_type'], ['BUS', 'MINIBUS'], true)) {
        $errors['vehicle_type'] = 'Choose Bus or Minibus.';
    }

    $totalSeats = filter_var($form['total_seats'], FILTER_VALIDATE_INT, [
        'options' => ['min_range' => 1, 'max_range' => 100],
    ]);
    if ($totalSeats === false) {
        $errors['total_seats'] = 'Total seats must be a whole number between 1 and 100.';
    }

    $fare = filter_var($form['fare_etb'], FILTER_VALIDATE_FLOAT);
    if ($fare === false || $fare <= 0 || $fare > 100000) {
        $errors['fare_etb'] = 'Enter a valid fare per seat greater than 0.';
    }

    $allowedStatuses = ['ACTIVE', 'FULL', 'CANCELLED'];
    if (!in_array($form['status'], $allowedStatuses, true)) {
        $errors['status'] = 'Choose a valid trip status.';
    }

    if (!$errors && $totalSeats !== false && $fare !== false) {
        $db->beginTransaction();

        try {
            if ($tripId > 0) {
                $lock = $db->prepare('SELECT * FROM trips WHERE trip_id = ? FOR UPDATE');
                $lock->execute([$tripId]);
                $existing = $lock->fetch();
                if (!$existing) {
                    throw new DomainException('That trip no longer exists.');
                }

                $heldStatement = $db->prepare(
                    "SELECT COALESCE(SUM(seats), 0) FROM bookings
                     WHERE trip_id = ? AND status IN ('CONFIRMED', 'PENDING_PAYMENT')"
                );
                $heldStatement->execute([$tripId]);
                $heldSeats = (int) $heldStatement->fetchColumn();

                if ($totalSeats < $heldSeats) {
                    throw new DomainException(
                        'Total seats cannot be lower than ' . $heldSeats . ' seats already confirmed or held by pending payments.'
                    );
                }

                $availableSeats = $totalSeats - $heldSeats;
                $status = $normalizeStatus($form['status'], $availableSeats);

                $update = $db->prepare(
                    'UPDATE trips
                     SET route_id = ?, departure_date = ?, departure_time = ?, vehicle_plate = ?,
                         vehicle_type = ?, total_seats = ?, available_seats = ?, fare_etb = ?,
                         status = ?, updated_at = NOW()
                     WHERE trip_id = ?'
                );
                $update->execute([
                    $routeId,
                    $form['departure_date'],
                    $form['departure_time'],
                    $form['vehicle_plate'],
                    $form['vehicle_type'],
                    $totalSeats,
                    $availableSeats,
                    round((float) $fare, 2),
                    $status,
                    $tripId,
                ]);

                $db->commit();
                flash('success', 'Trip updated. Available seats are now ' . $availableSeats . '.');
                redirect('admin/trips.php');
            }

            $availableSeats = $totalSeats;
            $status = $normalizeStatus($form['status'], $availableSeats);

            $insert = $db->prepare(
                'INSERT INTO trips
                    (route_id, departure_date, departure_time, vehicle_plate, vehicle_type,
                     total_seats, available_seats, fare_etb, status, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())'
            );
            $insert->execute([
                $routeId,
                $form['departure_date'],
                $form['departure_time'],
                $form['vehicle_plate'],
                $form['vehicle_type'],
                $totalSeats,
                $availableSeats,
                round((float) $fare, 2),
                $status,
            ]);

            $db->commit();
            flash('success', 'Trip scheduled with ' . $availableSeats . ' available seats.');
            redirect('admin/trips.php');
        } catch (DomainException $error) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            $errors['general'] = $error->getMessage();
        } catch (Throwable $error) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            error_log('Trip save failed: ' . $error->getMessage());
            $errors['general'] = 'We could not save this trip. Please check the values and try again.';
        }
    }

    if ($tripId > 0) {
        $held = $db->prepare(
            "SELECT COALESCE(SUM(seats), 0) FROM bookings
             WHERE trip_id = ? AND status IN ('CONFIRMED', 'PENDING_PAYMENT')"
        );
        $held->execute([$tripId]);
        $editingBooked = (int) $held->fetchColumn();
    }
}

$trips = $db->query(
    "SELECT t.*, r.destination_name,
            (SELECT COUNT(*) FROM bookings b WHERE b.trip_id = t.trip_id) AS booking_count,
            (SELECT COALESCE(SUM(b.seats), 0) FROM bookings b
             WHERE b.trip_id = t.trip_id AND b.status IN ('CONFIRMED', 'PENDING_PAYMENT')) AS held_seats
     FROM trips t
     JOIN routes r ON r.route_id = t.route_id
     WHERE TIMESTAMP(t.departure_date, t.departure_time) >= NOW()
     ORDER BY t.departure_date ASC, t.departure_time ASC, t.trip_id ASC"
)->fetchAll();

$isEditing = (int) $form['trip_id'] > 0;

$layout = 'admin';
$activeNav = 'trips';
$pageTitle = 'Trips';
require dirname(__DIR__) . '/includes/header.php';
?>

<div class="admin-head">
    <div>
        <h1>Trips</h1>
        <p>Add and edit trips from Bahirdar.</p>
    </div>
    <?php if ($isEditing): ?>
        <div class="admin-head-actions">
            <a class="btn btn-secondary btn-sm" href="<?= e(url('admin/trips.php')) ?>">New trip</a>
        </div>
    <?php endif; ?>
</div>

<?php if ($errors): ?>
    <div class="alert alert-error" role="alert">
        <div>
            <strong>Please fix the following:</strong>
            <ul class="error-list">
                <?php foreach ($errors as $message): ?>
                    <li><?= e($message) ?></li>
                <?php endforeach; ?>
            </ul>
        </div>
    </div>
<?php endif; ?>

<section class="card" id="trip-form">
    <div class="card-head">
        <div>
            <h2 class="card-title"><?= $isEditing ? 'Edit trip' : 'Schedule a trip' ?></h2>
            <p class="card-sub"><?= $isEditing ? 'Available seats are recalculated from total seats minus confirmed and pending seats.' : 'All trips depart from Bahirdar terminal.' ?></p>
        </div>
    </div>
    <div class="card-body">
        <?php if (!$routes): ?>
            <div class="alert alert-warning" role="status">
                <div>Add a route before adding a trip. <a href="<?= e(url('admin/routes.php')) ?>">Go to routes</a>.</div>
            </div>
        <?php endif; ?>

        <?php if ($isEditing && $editingBooked > 0): ?>
            <div class="alert alert-info" role="status">
                <div><strong><?= e($editingBooked) ?></strong> <?= $editingBooked === 1 ? 'seat is' : 'seats are' ?> already booked or on hold. Total seats cannot be less than that.</div>
            </div>
        <?php endif; ?>

        <form method="post" action="<?= e(url('admin/trips.php')) ?>" class="form-grid cols-2" data-trip-form>
            <?= csrf_field() ?>
            <input type="hidden" name="action" value="save">
            <input type="hidden" name="trip_id" value="<?= e((int) $form['trip_id']) ?>">

            <div class="field span-2">
                <label for="route_id">Route</label>
                <select id="route_id" name="route_id" class="input" data-route-select required>
                    <option value="">Select a route</option>
                    <?php foreach ($routes as $route): ?>
                        <option value="<?= e((int) $route['route_id']) ?>"
                                data-bus-fare="<?= e(number_format((float) $route['bus_fare'], 2, '.', '')) ?>"
                                data-minibus-fare="<?= e(number_format((float) $route['minibus_fare'], 2, '.', '')) ?>"
                                <?= (string) $route['route_id'] === (string) $form['route_id'] ? 'selected' : '' ?>>
                            Bahirdar &rarr; <?= e($route['destination_name']) ?> (<?= e((int) $route['distance_km']) ?> km)<?= (int) $route['is_active'] === 1 ? '' : ' - inactive' ?>
                        </option>
                    <?php endforeach; ?>
                </select>
            </div>

            <div class="field">
                <label for="vehicle_type">Vehicle type</label>
                <select id="vehicle_type" name="vehicle_type" class="input" data-vehicle-type required>
                    <option value="BUS"<?= $form['vehicle_type'] === 'BUS' ? ' selected' : '' ?>>Bus</option>
                    <option value="MINIBUS"<?= $form['vehicle_type'] === 'MINIBUS' ? ' selected' : '' ?>>Minibus</option>
                </select>
            </div>

            <div class="field">
                <label for="vehicle_plate">Vehicle plate</label>
                <input id="vehicle_plate" name="vehicle_plate" type="text" class="input" value="<?= e($form['vehicle_plate']) ?>" placeholder="e.g. AA-3-91462" maxlength="20" required>
            </div>

            <div class="field">
                <label for="departure_date">Departure date</label>
                <input id="departure_date" name="departure_date" type="date" class="input" value="<?= e($form['departure_date']) ?>" required>
            </div>

            <div class="field">
                <label for="departure_time">Departure time</label>
                <input id="departure_time" name="departure_time" type="time" class="input" value="<?= e(substr((string) $form['departure_time'], 0, 5)) ?>" required>
            </div>

            <div class="field">
                <label for="total_seats">Total seats</label>
                <input id="total_seats" name="total_seats" type="number" class="input" value="<?= e($form['total_seats']) ?>" min="1" max="100" step="1" required>
            </div>

            <div class="field">
                <label for="fare_etb">Fare per seat (ETB)</label>
                <input id="fare_etb" name="fare_etb" type="number" class="input" value="<?= e($form['fare_etb']) ?>" min="1" max="100000" step="0.01" data-fare-input<?= $isEditing ? '' : ' data-autofill="true"' ?> required>
                <span class="hint"><?= $isEditing ? 'Update the fare if this departure has a special price.' : 'Filled from the route fare when you choose a route and vehicle type.' ?></span>
            </div>

            <div class="field">
                <label for="status">Status</label>
                <select id="status" name="status" class="input" required>
                    <?php foreach (['ACTIVE' => 'Active', 'FULL' => 'Full', 'CANCELLED' => 'Cancelled'] as $value => $label): ?>
                        <option value="<?= e($value) ?>"<?= $form['status'] === $value ? ' selected' : '' ?>><?= e($label) ?></option>
                    <?php endforeach; ?>
                </select>
                <span class="hint">Active and Full change automatically with available seats.</span>
            </div>

            <div class="form-actions span-2">
                <button class="btn btn-primary" type="submit"<?= !$routes ? ' disabled' : '' ?>><?= $isEditing ? 'Save changes' : 'Schedule trip' ?></button>
                <?php if ($isEditing): ?>
                    <a class="btn btn-secondary" href="<?= e(url('admin/trips.php')) ?>">Cancel</a>
                <?php endif; ?>
            </div>
        </form>
    </div>
</section>

<section class="card mt-20">
    <div class="card-head">
        <div>
            <h2 class="card-title">Available trips</h2>
            <p class="card-sub"><?= count($trips) ?> <?= count($trips) === 1 ? 'trip' : 'trips' ?></p>
        </div>
    </div>

    <?php if ($trips): ?>
        <div class="table-wrap">
            <table class="data">
                <thead>
                    <tr>
                        <th scope="col">Trip</th>
                        <th scope="col">Vehicle</th>
                        <th scope="col">Seats</th>
                        <th scope="col">Fare</th>
                        <th scope="col">Status</th>
                        <th scope="col">Bookings</th>
                        <th scope="col">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    <?php foreach ($trips as $trip): ?>
                        <tr>
                            <td>
                                <span class="cell-main">Bahirdar &rarr; <?= e($trip['destination_name']) ?></span>
                                <span class="cell-sub"><?= e(format_date($trip['departure_date'])) ?> &middot; <?= e(format_time($trip['departure_time'])) ?></span>
                            </td>
                            <td>
                                <span class="cell-main"><?= e(ucfirst(strtolower((string) $trip['vehicle_type']))) ?></span>
                                <span class="cell-sub"><?= e($trip['vehicle_plate']) ?></span>
                            </td>
                            <td>
                                <span class="cell-main"><?= e((int) $trip['available_seats']) ?> available</span>
                                <span class="cell-sub"><?= e((int) $trip['total_seats']) ?> total &middot; <?= e((int) $trip['held_seats']) ?> held</span>
                            </td>
                            <td><?= e(format_etb($trip['fare_etb'])) ?></td>
                            <td><span class="<?= e(trip_status_class((string) $trip['status'])) ?>"><?= e(trip_status_label((string) $trip['status'])) ?></span></td>
                            <td><?= e((int) $trip['booking_count']) ?></td>
                            <td>
                                <div class="cell-actions">
                                    <a class="btn btn-secondary btn-xs" href="<?= e(url('admin/trips.php?edit=' . (int) $trip['trip_id'])) ?>#trip-form">Edit</a>
                                    <form method="post" action="<?= e(url('admin/trips.php')) ?>" data-confirm="Delete this trip to <?= e($trip['destination_name']) ?> on <?= e(format_date($trip['departure_date'])) ?>? This cannot be undone.">
                                        <?= csrf_field() ?>
                                        <input type="hidden" name="action" value="delete">
                                        <input type="hidden" name="trip_id" value="<?= e((int) $trip['trip_id']) ?>">
                                        <button class="btn btn-danger btn-xs" type="submit">Delete</button>
                                    </form>
                                </div>
                            </td>
                        </tr>
                    <?php endforeach; ?>
                </tbody>
            </table>
        </div>
    <?php else: ?>
        <div class="empty-state">
            <h3>No trips</h3>
            <p>Add a trip using the form above.</p>
        </div>
    <?php endif; ?>
</section>

    </main>
</div>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
