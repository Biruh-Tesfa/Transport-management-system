<?php
declare(strict_types=1);

function e(mixed $value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function url(string $path = ''): string
{
    $base = app_config()['base_url'];
    return $base . '/' . ltrim($path, '/');
}

function redirect(string $path): void
{
    if (preg_match('#^https?://#i', $path)) {
        header('Location: ' . $path);
        exit;
    }

    header('Location: ' . url($path));
    exit;
}

function safe_next_path(string $next, string $fallback = 'index.php'): string
{
    $next = trim($next);
    if (
        $next === ''
        || str_contains($next, '..')
        || str_contains($next, '\\')
        || str_starts_with($next, '//')
        || str_contains($next, ':')
    ) {
        return $fallback;
    }

    if (!preg_match('#^[A-Za-z0-9_\-./?=&%]+$#', $next)) {
        return $fallback;
    }

    return ltrim($next, '/');
}

function flash(string $type, string $message): void
{
    $_SESSION['flashes'][] = ['type' => $type, 'message' => $message];
}

function guest_booking_refs(): array
{
    $refs = $_SESSION['guest_bookings'] ?? [];
    if (!is_array($refs)) {
        return [];
    }

    $clean = [];
    foreach ($refs as $ref) {
        if (is_string($ref) && $ref !== '') {
            $clean[] = $ref;
        }
    }

    return array_values(array_unique($clean));
}

function remember_guest_booking(string $bookingRef): void
{
    $refs = guest_booking_refs();
    if (!in_array($bookingRef, $refs, true)) {
        $refs[] = $bookingRef;
    }

    $_SESSION['guest_bookings'] = array_slice($refs, -50);
}

function can_access_booking(string $bookingRef): bool
{
    return is_admin() || in_array($bookingRef, guest_booking_refs(), true);
}

function normalize_phone(string $phone): string
{
    $digits = preg_replace('/\D+/', '', $phone);
    $digits = is_string($digits) ? $digits : '';

    if (strlen($digits) === 12 && str_starts_with($digits, '251')) {
        return '0' . substr($digits, 3);
    }

    return $digits;
}

function booking_phone_matches(array $booking, string $phone): bool
{
    $expected = normalize_phone((string) ($booking['phone'] ?? ''));
    $given = normalize_phone($phone);

    return $expected !== '' && $given !== '' && hash_equals($expected, $given);
}

function pull_flashes(): array
{
    $flashes = $_SESSION['flashes'] ?? [];
    unset($_SESSION['flashes']);
    return is_array($flashes) ? $flashes : [];
}

function render_flashes(): void
{
    $flashes = pull_flashes();
    if (!$flashes) {
        return;
    }

    echo '<div class="flash-stack" aria-live="polite">';
    foreach ($flashes as $item) {
        $type = in_array($item['type'] ?? 'info', ['success', 'error', 'info', 'warning'], true)
            ? (string) $item['type']
            : 'info';
        $role = $type === 'error' ? 'alert' : 'status';
        echo '<div class="flash flash-' . e($type) . '" role="' . e($role) . '">'
            . e($item['message'] ?? '')
            . '</div>';
    }
    echo '</div>';
}

function csrf_token(): string
{
    if (empty($_SESSION['csrf_token']) || !is_string($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function csrf_field(): string
{
    return '<input type="hidden" name="csrf_token" value="' . e(csrf_token()) . '">';
}

function verify_csrf(): void
{
    $token = $_POST['csrf_token'] ?? '';
    if (!is_string($token) || !hash_equals(csrf_token(), $token)) {
        http_response_code(419);
        exit('Invalid or expired form token. Please go back and try again.');
    }
}

function format_date(?string $date): string
{
    if (!$date) {
        return '-';
    }
    $timestamp = strtotime($date);
    return $timestamp === false ? $date : date('M j, Y', $timestamp);
}

function format_time(?string $time): string
{
    if (!$time) {
        return '-';
    }
    $timestamp = strtotime($time);
    return $timestamp === false ? $time : date('g:i A', $timestamp);
}

function trip_period(?string $time): string
{
    $timestamp = $time ? strtotime($time) : false;
    if ($timestamp === false) {
        return '';
    }

    $hour = (int) date('G', $timestamp);
    if ($hour < 12) {
        return 'Morning';
    }
    if ($hour < 18) {
        return 'Afternoon';
    }
    return 'Evening';
}

function format_etb(float|int|string|null $amount): string
{
    $number = (float) ($amount ?? 0);
    $decimals = abs($number - round($number)) < 0.005 ? 0 : 2;
    return number_format($number, $decimals) . ' ETB';
}

function booking_status_label(string $status): string
{
    return match ($status) {
        'CONFIRMED' => 'Confirmed',
        'PENDING_PAYMENT' => 'Pending payment',
        'PAYMENT_FAILED' => 'Payment failed',
        default => ucwords(strtolower(str_replace('_', ' ', $status))),
    };
}

function booking_status_class(string $status): string
{
    return match ($status) {
        'CONFIRMED' => 'pill pill-success',
        'PENDING_PAYMENT' => 'pill pill-warn',
        'PAYMENT_FAILED' => 'pill pill-danger',
        default => 'pill pill-muted',
    };
}

function payment_status_label(string $status): string
{
    return match ($status) {
        'PENDING' => 'Pending',
        'SUCCESS' => 'Success',
        'FAILED' => 'Failed',
        default => ucfirst(strtolower($status)),
    };
}

function payment_status_class(string $status): string
{
    return match ($status) {
        'SUCCESS' => 'pill pill-success',
        'PENDING' => 'pill pill-warn',
        'FAILED' => 'pill pill-danger',
        default => 'pill pill-muted',
    };
}

function trip_status_label(string $status): string
{
    return match ($status) {
        'ACTIVE' => 'Active',
        'FULL' => 'Full',
        'CANCELLED' => 'Cancelled',
        default => ucfirst(strtolower($status)),
    };
}

function trip_status_class(string $status): string
{
    return match ($status) {
        'ACTIVE' => 'pill pill-success',
        'FULL' => 'pill pill-warn',
        'CANCELLED' => 'pill pill-danger',
        default => 'pill pill-muted',
    };
}

function bank_label(?string $bank): string
{
    return match (strtolower((string) $bank)) {
        'telebirr' => 'Telebirr',
        'cbe' => 'CBE',
        default => $bank !== null && $bank !== '' ? ucfirst((string) $bank) : 'Check.et',
    };
}

function fetch_active_routes(PDO $db): array
{
    return $db->query(
        'SELECT * FROM routes WHERE is_active = 1 ORDER BY destination_name'
    )->fetchAll();
}

function fetch_available_trips(PDO $db, ?string $date = null, string $destination = 'all', int $limit = 0): array
{
    $params = [];
    $sql = "SELECT t.*, r.destination_name, r.distance_km
            FROM trips t
            JOIN routes r ON r.route_id = t.route_id
            WHERE r.is_active = 1
              AND t.status = 'ACTIVE'
              AND t.available_seats > 0
              AND TIMESTAMP(t.departure_date, t.departure_time) >= NOW()";

    if ($date !== null) {
        $sql .= ' AND t.departure_date = ?';
        $params[] = $date;
    }
    if ($destination !== 'all' && ctype_digit($destination)) {
        $sql .= ' AND t.route_id = ?';
        $params[] = (int) $destination;
    }

    $sql .= ' ORDER BY t.departure_date ASC, t.departure_time ASC, t.trip_id ASC';
    if ($limit > 0) {
        $sql .= ' LIMIT ' . max(1, min(24, $limit));
    }

    $statement = $db->prepare($sql);
    $statement->execute($params);
    return $statement->fetchAll();
}

function find_trip(PDO $db, int $tripId): ?array
{
    $statement = $db->prepare(
        'SELECT t.*, r.destination_name, r.distance_km, r.bus_fare, r.minibus_fare,
                r.is_active AS route_active
         FROM trips t
         JOIN routes r ON r.route_id = t.route_id
         WHERE t.trip_id = ?'
    );
    $statement->execute([$tripId]);
    $trip = $statement->fetch();
    return $trip ?: null;
}

function is_trip_bookable(array $trip): bool
{
    if (($trip['status'] ?? '') !== 'ACTIVE') {
        return false;
    }
    if ((int) ($trip['available_seats'] ?? 0) <= 0) {
        return false;
    }
    if (isset($trip['route_active']) && (int) $trip['route_active'] !== 1) {
        return false;
    }

    $departure = strtotime((string) $trip['departure_date'] . ' ' . (string) $trip['departure_time']);
    return $departure !== false && $departure > time();
}

function restore_trip_seats(PDO $db, int $tripId, int $seats): void
{
    $statement = $db->prepare(
        "UPDATE trips
         SET available_seats = LEAST(total_seats, available_seats + ?),
             status = CASE WHEN status = 'FULL' THEN 'ACTIVE' ELSE status END,
             updated_at = NOW()
         WHERE trip_id = ?"
    );
    $statement->execute([$seats, $tripId]);
}

function release_expired_bookings(PDO $db): void
{
    $db->beginTransaction();

    try {
        $statement = $db->query(
            "SELECT booking_id, trip_id, seats
             FROM bookings
             WHERE status = 'PENDING_PAYMENT'
               AND expires_at IS NOT NULL
               AND expires_at < NOW()
             FOR UPDATE"
        );
        $expired = $statement->fetchAll();

        foreach ($expired as $booking) {
            $updateBooking = $db->prepare(
                "UPDATE bookings
                 SET status = 'PAYMENT_FAILED', updated_at = NOW()
                 WHERE booking_id = ? AND status = 'PENDING_PAYMENT'"
            );
            $updateBooking->execute([(int) $booking['booking_id']]);

            if ($updateBooking->rowCount() > 0) {
                restore_trip_seats($db, (int) $booking['trip_id'], (int) $booking['seats']);
            }
        }

        if ($expired) {
            $db->exec(
                "UPDATE payments p
                 JOIN bookings b ON b.booking_id = p.booking_id
                 SET p.status = 'FAILED', p.updated_at = NOW()
                 WHERE b.status = 'PAYMENT_FAILED' AND p.status = 'PENDING'"
            );
        }

        $db->commit();
    } catch (Throwable $error) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        throw $error;
    }
}

function find_booking(PDO $db, string $bookingRef): ?array
{
    $statement = $db->prepare(
        'SELECT b.*, t.departure_date, t.departure_time, t.vehicle_plate,
                t.vehicle_type, t.status AS trip_status, t.fare_etb, t.route_id,
                r.destination_name, r.distance_km, r.bus_fare, r.minibus_fare,
                p.payment_id, p.tx_ref, p.provider_reference, p.bank,
                p.amount AS payment_amount, p.gateway_amount, p.currency,
                p.status AS payment_status, p.payer_name, p.receiver_name,
                p.gateway_status, p.verified_at
         FROM bookings b
         JOIN trips t ON t.trip_id = b.trip_id
         JOIN routes r ON r.route_id = t.route_id
         LEFT JOIN payments p ON p.booking_id = b.booking_id
         WHERE b.booking_ref = ?
         ORDER BY p.payment_id DESC
         LIMIT 1'
    );
    $statement->execute([$bookingRef]);
    $row = $statement->fetch();
    return $row ?: null;
}

function make_booking_ref(): string
{
    return 'BDR-' . date('ymd') . '-' . strtoupper(bin2hex(random_bytes(4)));
}

function make_tx_ref(): string
{
    return 'TXN-' . date('ymdHis') . '-' . strtoupper(bin2hex(random_bytes(3)));
}

function render_trip_card(array $trip): void
{
    $vehicle = ucfirst(strtolower((string) $trip['vehicle_type']));
    ?>
    <article class="trip-card">
        <div class="trip-card-head">
            <p class="trip-route">Bahirdar <span class="arrow" aria-hidden="true">&rarr;</span> <?= e($trip['destination_name']) ?></p>
            <p class="trip-meta"><?= e((int) $trip['distance_km']) ?> km &middot; <?= e($vehicle) ?> &middot; <?= e($trip['vehicle_plate']) ?></p>
        </div>

        <div class="trip-card-grid">
            <div>
                <span class="label">Departure</span>
                <strong class="trip-time-value"><?= e(format_time($trip['departure_time'])) ?></strong>
                <small><?= e(format_date($trip['departure_date'])) ?> &middot; <?= e(trip_period($trip['departure_time'])) ?></small>
            </div>
            <div>
                <span class="label">Seats left</span>
                <strong><?= e((int) $trip['available_seats']) ?></strong>
                <small>of <?= e((int) $trip['total_seats']) ?> seats</small>
            </div>
            <div>
                <span class="label">Fare / seat</span>
                <strong class="trip-fare-value"><?= e(format_etb($trip['fare_etb'])) ?></strong>
                <small>Pay via Check.et</small>
            </div>
        </div>

        <div class="trip-card-foot">
            <a class="btn btn-primary btn-block" href="<?= e(url('book.php?trip_id=' . (int) $trip['trip_id'])) ?>">Book seats</a>
        </div>
    </article>
    <?php
}
