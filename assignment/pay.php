<?php
declare(strict_types=1);

require_once __DIR__ . '/includes/bootstrap.php';

$db = db();
release_expired_bookings($db);

$ref = trim((string) ($_POST['ref'] ?? $_GET['ref'] ?? ''));

if ($ref === '') {
    flash('error', 'Booking reference is missing.');
    redirect('my-bookings.php');
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    verify_csrf();
}

if (!can_access_booking($ref)) {
    flash('info', 'Enter the phone number used for this booking to open it.');
    redirect('my-bookings.php?ref=' . rawurlencode($ref));
}

$paymentError = '';
$selectedBank = strtolower(trim((string) ($_POST['bank'] ?? 'telebirr')));
if (!in_array($selectedBank, ['telebirr', 'cbe'], true)) {
    $selectedBank = 'telebirr';
}
$referenceValue = trim((string) ($_POST['transaction_reference'] ?? ''));

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $referenceValue = trim((string) ($_POST['transaction_reference'] ?? ''));

    if (!in_array($selectedBank, ['telebirr', 'cbe'], true)) {
        $paymentError = 'Choose Telebirr or CBE.';
    } elseif ($referenceValue === '') {
        $paymentError = 'Enter the transaction reference from your payment receipt.';
    } elseif (preg_match('/^[A-Za-z0-9._-]{4,80}$/', $referenceValue) !== 1) {
        $paymentError = 'Transaction reference must be 4-80 characters using letters, numbers, dots, dashes, or underscores.';
    } else {
        $result = process_payment_verification($db, $ref, $selectedBank, $referenceValue);

        if ($result['ok']) {
            flash('success', $result['message']);
            redirect('pay.php?ref=' . rawurlencode($ref));
        }

        $paymentError = $result['message'];
        release_expired_bookings($db);
    }
}

$booking = find_booking($db, $ref);

if (!$booking) {
    http_response_code(404);
    $pageTitle = 'Booking not found';
    $activeNav = 'bookings';
    require __DIR__ . '/includes/header.php';
    ?>
    <section class="section">
        <div class="container">
            <div class="card empty-state">
                <h3>Booking not found</h3>
                <p>This booking reference was not found. Check the reference and try again.</p>
                <div class="empty-actions">
                    <a class="btn btn-primary" href="<?= e(url('my-bookings.php')) ?>">My bookings</a>
                    <a class="btn btn-secondary" href="<?= e(url('trips.php')) ?>">Search trips</a>
                </div>
            </div>
        </div>
    </section>
</main>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
    <?php
    exit;
}

$checkConfig = app_config()['check_et'];
$client = new CheckEtClient($checkConfig);
$demoMode = $client->isDemoMode();
$gatewayConfigured = trim((string) $checkConfig['api_key']) !== '';
$telebirrAccount = payment_receiver_account('telebirr');
$cbeAccount = payment_receiver_account('cbe');
$telebirrReady = $telebirrAccount !== '';
$cbeReady = $cbeAccount !== '';
if ($selectedBank === 'telebirr' && !$telebirrReady && $cbeReady) {
    $selectedBank = 'cbe';
} elseif ($selectedBank === 'cbe' && !$cbeReady && $telebirrReady) {
    $selectedBank = 'telebirr';
}
$anyBankReady = $telebirrReady || $cbeReady;
$selectedBankReady = $selectedBank === 'telebirr' ? $telebirrReady : $cbeReady;
$bookingTotal = (float) $booking['total_amount'];

$verifiedAtLabel = '-';
if (!empty($booking['verified_at'])) {
    $verifiedTimestamp = strtotime((string) $booking['verified_at']);
    if ($verifiedTimestamp !== false) {
        $verifiedAtLabel = date('M j, Y \a\t g:i A', $verifiedTimestamp);
    }
}

$pageTitle = $booking['status'] === 'CONFIRMED'
    ? 'Booking confirmed'
    : ($booking['status'] === 'PAYMENT_FAILED' ? 'Payment not completed' : 'Complete payment');
$activeNav = 'bookings';
require __DIR__ . '/includes/header.php';
?>

<?php if ($booking['status'] === 'CONFIRMED'): ?>
    <section class="section section-tight">
        <div class="container">
            <article class="receipt-card">
                <div class="success-mark" aria-hidden="true">&#10003;</div>
                <p class="eyebrow">Payment verified</p>
                <h1>Booking confirmed</h1>
                <p class="receipt-lede">Show this booking reference at Bahirdar terminal before departure.</p>

                <div class="receipt-ref">
                    <span>Booking reference</span>
                    <strong><?= e($booking['booking_ref']) ?></strong>
                </div>

                <dl class="detail-grid">
                    <div>
                        <dt>Route</dt>
                        <dd>Bahirdar &rarr; <?= e($booking['destination_name']) ?></dd>
                    </div>
                    <div>
                        <dt>Departure</dt>
                        <dd><?= e(format_time($booking['departure_time'])) ?><small><?= e(format_date($booking['departure_date'])) ?></small></dd>
                    </div>
                    <div>
                        <dt>Passenger</dt>
                        <dd><?= e($booking['passenger_name']) ?><small><?= e($booking['phone']) ?></small></dd>
                    </div>
                    <div>
                        <dt>Seats</dt>
                        <dd><?= e((int) $booking['seats']) ?></dd>
                    </div>
                    <div>
                        <dt>Total paid</dt>
                        <dd><?= e(format_etb($booking['gateway_amount'] ?? $booking['total_amount'])) ?></dd>
                    </div>
                    <div>
                        <dt>Booking status</dt>
                        <dd><span class="pill pill-success">Confirmed</span></dd>
                    </div>
                    <div>
                        <dt>Payment method</dt>
                        <dd><?= e(bank_label($booking['bank'] ?? null)) ?><small>Verified via Check.et</small></dd>
                    </div>
                    <div>
                        <dt>Transaction reference</dt>
                        <dd class="mono"><?= e($booking['provider_reference'] ?? '-') ?></dd>
                    </div>
                    <div>
                        <dt>Verified at</dt>
                        <dd><?= e($verifiedAtLabel) ?></dd>
                    </div>
                    <div>
                        <dt>Vehicle</dt>
                        <dd><?= e(ucfirst(strtolower((string) $booking['vehicle_type']))) ?><small><?= e($booking['vehicle_plate']) ?></small></dd>
                    </div>
                </dl>

                <div class="receipt-actions">
                    <a class="btn btn-primary" href="<?= e(url('my-bookings.php')) ?>">View my bookings</a>
                    <a class="btn btn-secondary" href="<?= e(url('trips.php')) ?>">Book another trip</a>
                </div>
            </article>
        </div>
    </section>
<?php elseif ($booking['status'] === 'PAYMENT_FAILED'): ?>
    <section class="section section-tight">
        <div class="container">
            <article class="receipt-card receipt-failed">
                <div class="failure-mark" aria-hidden="true">!</div>
                <p class="eyebrow">Booking failed</p>
                <h1>Payment not completed</h1>
                <p class="receipt-lede">The payment was not completed in time, so the seats were released.</p>

                <div class="receipt-ref">
                    <span>Booking reference</span>
                    <strong><?= e($booking['booking_ref']) ?></strong>
                </div>

                <dl class="detail-grid">
                    <div>
                        <dt>Route</dt>
                        <dd>Bahirdar &rarr; <?= e($booking['destination_name']) ?></dd>
                    </div>
                    <div>
                        <dt>Departure</dt>
                        <dd><?= e(format_time($booking['departure_time'])) ?><small><?= e(format_date($booking['departure_date'])) ?></small></dd>
                    </div>
                    <div>
                        <dt>Seats released</dt>
                        <dd><?= e((int) $booking['seats']) ?></dd>
                    </div>
                    <div>
                        <dt>Booking status</dt>
                        <dd><span class="pill pill-danger">Payment failed</span></dd>
                    </div>
                </dl>

                <p class="receipt-help">If you already sent money, contact the admin with your booking reference and transaction reference.</p>

                <div class="receipt-actions">
                    <a class="btn btn-primary" href="<?= e(url('trips.php')) ?>">Search trips again</a>
                    <a class="btn btn-secondary" href="<?= e(url('my-bookings.php')) ?>">View my bookings</a>
                </div>
            </article>
        </div>
    </section>
<?php else: ?>
    <section class="page-head">
        <div class="container">
            <p class="eyebrow">Checkout</p>
            <h1>Pay for your booking</h1>
            <p>Send the fare to the account below, then enter the transaction reference to confirm the seats.</p>
        </div>
    </section>

    <section class="section section-tight">
        <div class="container">
            <ol class="checkout-steps" aria-label="Booking progress">
                <li class="is-done"><span>1</span>Booking created</li>
                <li class="is-current" aria-current="step"><span>2</span>Send and verify payment</li>
                <li><span>3</span>Confirmed</li>
            </ol>

            <div class="pay-layout">
                <aside class="summary-card">
                    <div class="summary-motif" aria-hidden="true"></div>
                    <p class="summary-label">Booking summary</p>
                    <h2>Bahirdar <span aria-hidden="true">&rarr;</span> <?= e($booking['destination_name']) ?></h2>
                    <p class="summary-meta">Reference <strong><?= e($booking['booking_ref']) ?></strong></p>

                    <dl class="summary-list">
                        <div>
                            <dt>Departure</dt>
                            <dd><?= e(format_time($booking['departure_time'])) ?><small><?= e(format_date($booking['departure_date'])) ?> &middot; <?= e(trip_period($booking['departure_time'])) ?></small></dd>
                        </div>
                        <div>
                            <dt>Passenger</dt>
                            <dd><?= e($booking['passenger_name']) ?><small><?= e($booking['phone']) ?></small></dd>
                        </div>
                        <div>
                            <dt>Seats</dt>
                            <dd><?= e((int) $booking['seats']) ?><small><?= e(format_etb($booking['fare_etb'])) ?> per seat</small></dd>
                        </div>
                        <div>
                            <dt>Total to pay</dt>
                            <dd class="summary-total"><?= e(format_etb($bookingTotal)) ?></dd>
                        </div>
                    </dl>

                    <div class="hold-notice" aria-live="polite">
                        <span class="hold-dot" aria-hidden="true"></span>
                        <div>
                            <strong>Seats held for <span data-expires-at="<?= e(date('c', strtotime((string) $booking['expires_at']))) ?>" data-server-now="<?= e((string) time()) ?>">a few minutes</span></strong>
                            <small>Hold ends at <?= e(format_time(date('H:i:s', strtotime((string) $booking['expires_at'])))) ?>. Unpaid bookings are released.</small>
                        </div>
                    </div>
                </aside>

                <section class="panel">
                    <div class="panel-head">
                        <div>
                            <h2 class="panel-title">Pay with Telebirr or CBE</h2>
                            <p class="panel-sub">Send exactly <?= e(format_etb($bookingTotal)) ?> to the account for your chosen bank.</p>
                        </div>
                        <span class="pill pill-warn">Awaiting payment</span>
                    </div>

                    <?php if (!$gatewayConfigured): ?>
                        <div class="alert alert-warning" role="status">
                            <div><strong>Check.et is not configured.</strong> Add <code>CHECK_ET_API_KEY</code> and the receiving account numbers in the server settings.</div>
                        </div>
                    <?php elseif (!$selectedBankReady): ?>
                        <div class="alert alert-warning" role="status">
                            <div><strong>The receiving account is not configured.</strong> Add the Telebirr and CBE receiving accounts in the server settings. Do not send money until an account is shown below.</div>
                        </div>
                    <?php endif; ?>

                    <?php if ($paymentError !== ''): ?>
                        <div class="alert alert-error" role="alert"><?= e($paymentError) ?></div>
                    <?php endif; ?>

                    <div class="account-grid">
                        <article class="account-card">
                            <span class="account-bank">Telebirr</span>
                            <span class="account-label">Send the fare to</span>
                            <div class="account-number-row">
                                <code class="account-number"><?= e($telebirrReady ? $telebirrAccount : 'Not configured') ?></code>
                                <?php if ($telebirrReady): ?>
                                    <button class="copy-btn" type="button" data-copy="<?= e($telebirrAccount) ?>">Copy</button>
                                <?php endif; ?>
                            </div>
                            <small>Use the Telebirr transaction number from your receipt.</small>
                        </article>
                        <article class="account-card">
                            <span class="account-bank">CBE</span>
                            <span class="account-label">Send the fare to</span>
                            <div class="account-number-row">
                                <code class="account-number"><?= e($cbeReady ? $cbeAccount : 'Not configured') ?></code>
                                <?php if ($cbeReady): ?>
                                    <button class="copy-btn" type="button" data-copy="<?= e($cbeAccount) ?>">Copy</button>
                                <?php endif; ?>
                            </div>
                            <small>Use the CBE transaction reference from your receipt.</small>
                        </article>
                    </div>

                    <form method="post" action="<?= e(url('pay.php')) ?>" class="form-grid pay-form" data-submit-once>
                        <?= csrf_field() ?>
                        <input type="hidden" name="ref" value="<?= e($booking['booking_ref']) ?>">

                        <fieldset class="field bank-fieldset">
                            <legend>Payment method</legend>
                            <div class="bank-options">
                                <label class="bank-option">
                                    <input type="radio" name="bank" value="telebirr"<?= $selectedBank === 'telebirr' ? ' checked' : '' ?><?= $telebirrReady ? '' : ' disabled' ?> required>
                                    <span>
                                        <strong>Telebirr</strong>
                                        <small>Verify a Telebirr transaction number</small>
                                    </span>
                                </label>
                                <label class="bank-option">
                                    <input type="radio" name="bank" value="cbe"<?= $selectedBank === 'cbe' ? ' checked' : '' ?><?= $cbeReady ? '' : ' disabled' ?> required>
                                    <span>
                                        <strong>CBE</strong>
                                        <small>Verify a CBE transaction reference</small>
                                    </span>
                                </label>
                            </div>
                        </fieldset>

                        <div class="field">
                            <label for="transaction_reference">Transaction reference</label>
                            <input id="transaction_reference" name="transaction_reference" type="text" class="input" value="<?= e($referenceValue) ?>" placeholder="e.g. DLL7VB5QOF from your receipt" autocomplete="off" autocapitalize="characters" spellcheck="false" pattern="[A-Za-z0-9._-]{4,80}" minlength="4" maxlength="80" required>
                            <span class="hint">Use the reference exactly as shown on your payment receipt.</span>
                        </div>

                        <button class="btn btn-primary btn-block" type="submit" data-submit-text="Verifying payment..."<?= $anyBankReady ? '' : ' disabled' ?>>Verify payment</button>
                        <p class="verify-note">The reference is checked with Check.et before the booking is confirmed.</p>
                    </form>
                </section>
            </div>
        </div>
    </section>
<?php endif; ?>

</main>
<script src="<?= e(url('assets/js/main.js')) ?>" defer></script>
</body>
</html>
