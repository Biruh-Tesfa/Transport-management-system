<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';
require_admin();

$db = db();
$errors = [];

$form = [
    'route_id' => 0,
    'destination_name' => '',
    'distance_km' => '',
    'bus_fare' => '',
    'minibus_fare' => '',
    'is_active' => 1,
];

$editId = (int) ($_GET['edit'] ?? 0);
if ($editId > 0) {
    $statement = $db->prepare('SELECT * FROM routes WHERE route_id = ?');
    $statement->execute([$editId]);
    $route = $statement->fetch();
    if (!$route) {
        flash('error', 'That route could not be found.');
        redirect('admin/routes.php');
    }
    $form = $route;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
    $action = (string) ($_POST['action'] ?? 'save');

    if ($action === 'delete') {
        $routeId = (int) ($_POST['route_id'] ?? 0);
        $tripCount = $db->prepare('SELECT COUNT(*) FROM trips WHERE route_id = ?');
        $tripCount->execute([$routeId]);

        if ((int) $tripCount->fetchColumn() > 0) {
            flash('error', 'This route has trips and cannot be deleted. Set it to inactive instead to hide it from passengers.');
        } else {
            $delete = $db->prepare('DELETE FROM routes WHERE route_id = ?');
            $delete->execute([$routeId]);
            flash('success', $delete->rowCount() > 0 ? 'Route deleted.' : 'Route was not found.');
        }

        redirect('admin/routes.php');
    }

    $routeId = (int) ($_POST['route_id'] ?? 0);
    $form = [
        'route_id' => $routeId,
        'destination_name' => trim((string) ($_POST['destination_name'] ?? '')),
        'distance_km' => trim((string) ($_POST['distance_km'] ?? '')),
        'bus_fare' => trim((string) ($_POST['bus_fare'] ?? '')),
        'minibus_fare' => trim((string) ($_POST['minibus_fare'] ?? '')),
        'is_active' => isset($_POST['is_active']) ? 1 : 0,
    ];

    $nameLength = strlen($form['destination_name']);
    if ($nameLength < 2 || $nameLength > 100) {
        $errors['destination_name'] = 'Enter a destination name between 2 and 100 characters.';
    }

    $distance = filter_var($form['distance_km'], FILTER_VALIDATE_INT, [
        'options' => ['min_range' => 1, 'max_range' => 5000],
    ]);
    if ($distance === false) {
        $errors['distance_km'] = 'Distance must be a whole number between 1 and 5000 km.';
    }

    $busFare = filter_var($form['bus_fare'], FILTER_VALIDATE_FLOAT);
    if ($busFare === false || $busFare <= 0 || $busFare > 100000) {
        $errors['bus_fare'] = 'Enter a valid bus fare greater than 0.';
    }

    $minibusFare = filter_var($form['minibus_fare'], FILTER_VALIDATE_FLOAT);
    if ($minibusFare === false || $minibusFare <= 0 || $minibusFare > 100000) {
        $errors['minibus_fare'] = 'Enter a valid minibus fare greater than 0.';
    }

    if (!isset($errors['destination_name'])) {
        $duplicate = $db->prepare('SELECT route_id FROM routes WHERE destination_name = ? AND route_id <> ? LIMIT 1');
        $duplicate->execute([$form['destination_name'], $routeId]);
        if ($duplicate->fetch()) {
            $errors['destination_name'] = 'A route with this destination already exists.';
        }
    }

    if (!$errors) {
        try {
            if ($routeId > 0) {
                $update = $db->prepare(
                    'UPDATE routes
                     SET destination_name = ?, distance_km = ?, bus_fare = ?, minibus_fare = ?, is_active = ?, updated_at = NOW()
                     WHERE route_id = ?'
                );
                $update->execute([
                    $form['destination_name'],
                    (int) $distance,
                    round((float) $busFare, 2),
                    round((float) $minibusFare, 2),
                    (int) $form['is_active'],
                    $routeId,
                ]);
                flash('success', 'Route updated.');
            } else {
                $insert = $db->prepare(
                    'INSERT INTO routes (destination_name, distance_km, bus_fare, minibus_fare, is_active, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, NOW(), NOW())'
                );
                $insert->execute([
                    $form['destination_name'],
                    (int) $distance,
                    round((float) $busFare, 2),
                    round((float) $minibusFare, 2),
                    (int) $form['is_active'],
                ]);
                flash('success', 'Route created.');
            }

            redirect('admin/routes.php');
        } catch (PDOException $error) {
            error_log('Route save failed: ' . $error->getMessage());
            $errors['general'] = 'We could not save this route. Check the values and try again.';
        }
    }
}

$routes = $db->query(
    'SELECT r.*, (SELECT COUNT(*) FROM trips t WHERE t.route_id = r.route_id) AS trip_count
     FROM routes r
     ORDER BY r.is_active DESC, r.destination_name ASC'
)->fetchAll();

$isEditing = (int) $form['route_id'] > 0;

$layout = 'admin';
$activeNav = 'routes';
$pageTitle = 'Routes';
require dirname(__DIR__) . '/includes/header.php';
?>

<div class="admin-head">
    <div>
        <h1>Routes</h1>
        <p>Destinations and fares from Bahirdar terminal.</p>
    </div>
    <?php if ($isEditing): ?>
        <div class="admin-head-actions">
            <a class="btn btn-secondary btn-sm" href="<?= e(url('admin/routes.php')) ?>">New route</a>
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

<section class="card" id="route-form">
    <div class="card-head">
        <div>
            <h2 class="card-title"><?= $isEditing ? 'Edit route' : 'Add a route' ?></h2>
            <p class="card-sub"><?= $isEditing ? 'Update the destination, distance, fares, or visibility.' : 'All routes start from Bahirdar terminal.' ?></p>
        </div>
    </div>
    <div class="card-body">
        <form method="post" action="<?= e(url('admin/routes.php')) ?>" class="form-grid cols-2">
            <?= csrf_field() ?>
            <input type="hidden" name="action" value="save">
            <input type="hidden" name="route_id" value="<?= e((int) $form['route_id']) ?>">

            <div class="field span-2">
                <label for="destination_name">Destination name</label>
                <input id="destination_name" name="destination_name" type="text" class="input" value="<?= e($form['destination_name']) ?>" placeholder="e.g. Gondar" maxlength="100" required>
            </div>

            <div class="field">
                <label for="distance_km">Distance from Bahirdar (km)</label>
                <input id="distance_km" name="distance_km" type="number" class="input" value="<?= e($form['distance_km']) ?>" min="1" max="5000" step="1" required>
            </div>

            <div class="field">
                <label for="bus_fare">Bus fare (ETB)</label>
                <input id="bus_fare" name="bus_fare" type="number" class="input" value="<?= e($form['bus_fare']) ?>" min="1" max="100000" step="0.01" required>
            </div>

            <div class="field">
                <label for="minibus_fare">Minibus fare (ETB)</label>
                <input id="minibus_fare" name="minibus_fare" type="number" class="input" value="<?= e($form['minibus_fare']) ?>" min="1" max="100000" step="0.01" required>
            </div>

            <div class="field field-check">
                <span class="field-label">Availability</span>
                <label class="checkbox-label">
                    <input type="checkbox" name="is_active" value="1"<?= (int) $form['is_active'] === 1 ? ' checked' : '' ?>>
                    <span>Active - show this route to passengers</span>
                </label>
            </div>

            <div class="form-actions span-2">
                <button class="btn btn-primary" type="submit"><?= $isEditing ? 'Save changes' : 'Create route' ?></button>
                <?php if ($isEditing): ?>
                    <a class="btn btn-secondary" href="<?= e(url('admin/routes.php')) ?>">Cancel</a>
                <?php endif; ?>
            </div>
        </form>
    </div>
</section>

<section class="card mt-20">
    <div class="card-head">
        <div>
            <h2 class="card-title">All routes</h2>
            <p class="card-sub"><?= count($routes) ?> <?= count($routes) === 1 ? 'route' : 'routes' ?> in total</p>
        </div>
    </div>

    <?php if ($routes): ?>
        <div class="table-wrap">
            <table class="data">
                <thead>
                    <tr>
                        <th scope="col">Destination</th>
                        <th scope="col">Distance</th>
                        <th scope="col">Bus fare</th>
                        <th scope="col">Minibus fare</th>
                        <th scope="col">Trips</th>
                        <th scope="col">Status</th>
                        <th scope="col">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    <?php foreach ($routes as $route): ?>
                        <tr>
                            <td><span class="cell-main">Bahirdar &rarr; <?= e($route['destination_name']) ?></span></td>
                            <td><?= e((int) $route['distance_km']) ?> km</td>
                            <td><?= e(format_etb($route['bus_fare'])) ?></td>
                            <td><?= e(format_etb($route['minibus_fare'])) ?></td>
                            <td><?= e((int) $route['trip_count']) ?></td>
                            <td>
                                <span class="<?= (int) $route['is_active'] === 1 ? 'pill pill-success' : 'pill pill-muted' ?>">
                                    <?= (int) $route['is_active'] === 1 ? 'Active' : 'Inactive' ?>
                                </span>
                            </td>
                            <td>
                                <div class="cell-actions">
                                    <a class="btn btn-secondary btn-xs" href="<?= e(url('admin/routes.php?edit=' . (int) $route['route_id'])) ?>#route-form">Edit</a>
                                    <form method="post" action="<?= e(url('admin/routes.php')) ?>" data-confirm="Delete the route to <?= e($route['destination_name']) ?>? This cannot be undone.">
                                        <?= csrf_field() ?>
                                        <input type="hidden" name="action" value="delete">
                                        <input type="hidden" name="route_id" value="<?= e((int) $route['route_id']) ?>">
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
            <h3>No routes yet</h3>
            <p>Add a route using the form above.</p>
        </div>
    <?php endif; ?>
</section>

    </main>
</div>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
