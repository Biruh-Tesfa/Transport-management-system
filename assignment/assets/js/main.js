(function () {
    'use strict';

    function formatEtb(amount) {
        var value = Number(amount);
        if (!isFinite(value)) {
            return '';
        }

        var hasFraction = Math.abs(value - Math.round(value)) >= 0.005;
        var formatter = new Intl.NumberFormat('en-US', {
            minimumFractionDigits: hasFraction ? 2 : 0,
            maximumFractionDigits: hasFraction ? 2 : 0
        });

        return formatter.format(value) + ' ETB';
    }

    

    function initNavToggles() {
        var toggles = Array.prototype.slice.call(document.querySelectorAll('[data-nav-toggle]'));
        if (!toggles.length) {
            return;
        }

        function targetFor(toggle) {
            return document.getElementById(toggle.getAttribute('data-nav-toggle') || '');
        }

        function setExpanded(toggle, expanded) {
            toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        }

        function closeToggle(toggle) {
            var target = targetFor(toggle);
            if (!target) {
                return;
            }
            target.classList.remove('is-open');
            setExpanded(toggle, false);
        }

        function closeAll(except) {
            toggles.forEach(function (toggle) {
                if (toggle !== except) {
                    closeToggle(toggle);
                }
            });
        }

        toggles.forEach(function (toggle) {
            var target = targetFor(toggle);
            if (!target) {
                return;
            }

            toggle.addEventListener('click', function (event) {
                event.stopPropagation();
                var willOpen = !target.classList.contains('is-open');
                closeAll(toggle);
                target.classList.toggle('is-open', willOpen);
                setExpanded(toggle, willOpen);
            });
        });

        document.addEventListener('click', function (event) {
            toggles.forEach(function (toggle) {
                var target = targetFor(toggle);
                if (!target || !target.classList.contains('is-open')) {
                    return;
                }
                if (target.contains(event.target) || toggle.contains(event.target)) {
                    return;
                }
                closeToggle(toggle);
            });
        });

        document.addEventListener('keydown', function (event) {
            if (event.key !== 'Escape') {
                return;
            }
            toggles.forEach(function (toggle) {
                var target = targetFor(toggle);
                if (!target || !target.classList.contains('is-open')) {
                    return;
                }
                closeToggle(toggle);
                toggle.focus();
            });
        });

        var navLinks = document.querySelectorAll('#primary-nav a, #admin-sidebar a');
        Array.prototype.forEach.call(navLinks, function (link) {
            link.addEventListener('click', function () {
                closeAll(null);
            });
        });

        window.addEventListener('resize', function () {
            if (window.innerWidth > 960) {
                closeAll(null);
            }
        });
    }

    

    function initFlashMessages() {
        var flashes = document.querySelectorAll('.flash');
        Array.prototype.forEach.call(flashes, function (flash) {
            function dismiss() {
                if (flash.classList.contains('is-hiding')) {
                    return;
                }
                flash.classList.add('is-hiding');
                window.setTimeout(function () {
                    if (flash.parentNode) {
                        flash.parentNode.removeChild(flash);
                    }
                }, 240);
            }

            if (!flash.classList.contains('flash-error')) {
                window.setTimeout(dismiss, 6500);
            }

            flash.addEventListener('click', dismiss);
        });
    }

    

    function initPasswordToggles() {
        var buttons = document.querySelectorAll('[data-toggle-password]');
        Array.prototype.forEach.call(buttons, function (button) {
            var input = document.getElementById(button.getAttribute('data-toggle-password') || '');
            if (!input) {
                return;
            }

            button.addEventListener('click', function () {
                var show = input.type === 'password';
                input.type = show ? 'text' : 'password';
                button.textContent = show ? 'Hide' : 'Show';
                button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
                input.focus({ preventScroll: true });
            });
        });
    }

    function initPasswordMatch() {
        var fields = document.querySelectorAll('[data-password-match]');
        Array.prototype.forEach.call(fields, function (field) {
            var target = document.getElementById(field.getAttribute('data-password-match') || '');
            if (!target) {
                return;
            }

            var message = 'The two passwords do not match.';

            function validate() {
                if (field.value === '') {
                    field.setCustomValidity('');
                } else if (field.value !== target.value) {
                    field.setCustomValidity(message);
                } else {
                    field.setCustomValidity('');
                }
            }

            field.addEventListener('input', validate);
            target.addEventListener('input', validate);
            field.addEventListener('blur', validate);
            validate();
        });
    }

    

    function initConfirmForms() {
        var forms = document.querySelectorAll('form[data-confirm]');
        Array.prototype.forEach.call(forms, function (form) {
            form.addEventListener('submit', function (event) {
                var message = form.getAttribute('data-confirm') || 'Are you sure you want to continue?';
                if (!window.confirm(message)) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
            });
        });
    }

    

    function initBookingForms() {
        var forms = document.querySelectorAll('[data-booking-form]');
        Array.prototype.forEach.call(forms, function (form) {
            var fare = parseFloat(form.getAttribute('data-fare') || '0');
            var maxSeats = parseInt(form.getAttribute('data-max-seats') || '0', 10);
            var seatsInput = form.querySelector('input[name="seats"]');
            var totalOutput = form.querySelector('[data-total-output]');
            var errorOutput = form.querySelector('[data-booking-error]');

            if (!seatsInput || !totalOutput || !isFinite(fare) || !isFinite(maxSeats)) {
                return;
            }

            function update() {
                var raw = seatsInput.value.trim();
                var seats = Number(raw);
                var wholeNumber = /^\d+$/.test(raw) && isFinite(seats) && Math.floor(seats) === seats;
                var message = '';

                if (raw === '') {
                    message = 'Enter the number of seats.';
                } else if (!wholeNumber) {
                    message = 'Seats must be a whole number.';
                } else if (seats < 1) {
                    message = 'Choose at least 1 seat.';
                } else if (seats > maxSeats) {
                    message = 'Only ' + maxSeats + ' ' + (maxSeats === 1 ? 'seat is' : 'seats are') + ' available on this trip.';
                }

                if (message === '') {
                    totalOutput.textContent = formatEtb(fare * seats);
                    seatsInput.setCustomValidity('');
                } else {
                    var previewSeats = wholeNumber && seats > 0
                        ? Math.max(1, Math.min(seats, maxSeats))
                        : 1;
                    totalOutput.textContent = formatEtb(fare * previewSeats);
                    seatsInput.setCustomValidity(message);
                }

                if (errorOutput) {
                    errorOutput.textContent = message;
                }
            }

            seatsInput.addEventListener('input', update);
            seatsInput.addEventListener('change', update);
            update();
        });
    }

    

    function initSubmitOnce() {
        var forms = document.querySelectorAll('form[data-submit-once]');
        Array.prototype.forEach.call(forms, function (form) {
            form.addEventListener('submit', function (event) {
                if (event.defaultPrevented) {
                    return;
                }

                if (form.dataset.submitting === '1') {
                    event.preventDefault();
                    return;
                }

                form.dataset.submitting = '1';
                var button = form.querySelector('button[type="submit"]');
                if (!button) {
                    return;
                }

                var pendingText = button.getAttribute('data-submit-text');
                if (pendingText) {
                    button.textContent = pendingText;
                }
                button.disabled = true;
                button.setAttribute('aria-busy', 'true');

                window.setTimeout(function () {
                    if (!button.disabled) {
                        return;
                    }
                    button.disabled = false;
                    button.removeAttribute('aria-busy');
                    form.dataset.submitting = '';
                }, 15000);
            });
        });
    }

    

    function initCopyButtons() {
        var buttons = document.querySelectorAll('[data-copy]');
        if (!buttons.length) {
            return;
        }

        function fallbackCopy(text) {
            var textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.top = '-1000px';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();

            var ok = false;
            try {
                ok = document.execCommand('copy');
            } catch (error) {
                ok = false;
            }

            document.body.removeChild(textarea);
            return ok;
        }

        function markCopied(button) {
            if (!button.dataset.originalLabel) {
                button.dataset.originalLabel = button.textContent;
            }
            button.textContent = 'Copied';
            window.clearTimeout(button._copyTimer);
            button._copyTimer = window.setTimeout(function () {
                button.textContent = button.dataset.originalLabel || 'Copy';
            }, 1600);
        }

        Array.prototype.forEach.call(buttons, function (button) {
            button.addEventListener('click', function () {
                var text = button.getAttribute('data-copy') || '';
                if (text === '') {
                    return;
                }

                if (navigator.clipboard && window.isSecureContext) {
                    navigator.clipboard.writeText(text).then(function () {
                        markCopied(button);
                    }).catch(function () {
                        if (fallbackCopy(text)) {
                            markCopied(button);
                        }
                    });
                } else if (fallbackCopy(text)) {
                    markCopied(button);
                }
            });
        });
    }

    

    function initHoldCountdowns() {
        var nodes = document.querySelectorAll('[data-expires-at]');
        if (!nodes.length) {
            return;
        }

        var inCheckout = Boolean(document.querySelector('.pay-layout'));
        var reloadKey = 'menaheriya:hold-reload:' + window.location.pathname + window.location.search;
        var reloaded = false;
        var timer = null;

        var firstNode = nodes[0];
        var serverNow = parseInt(firstNode.getAttribute('data-server-now') || '', 10);
        var clockOffset = isFinite(serverNow) && serverNow > 0
            ? serverNow * 1000 - Date.now()
            : 0;

        function formatRemaining(totalSeconds) {
            var minutes = Math.floor(totalSeconds / 60);
            var seconds = totalSeconds % 60;
            if (minutes >= 60) {
                return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
            }
            return minutes + 'm ' + String(seconds).padStart(2, '0') + 's';
        }

        function disableCheckout() {
            if (!inCheckout) {
                return;
            }
            var form = document.querySelector('form.pay-form');
            if (!form) {
                return;
            }
            var button = form.querySelector('button[type="submit"]');
            if (button) {
                button.disabled = true;
                button.textContent = 'Hold expired';
            }
        }

        function tick() {
            var now = Date.now() + clockOffset;
            var anyActive = false;

            Array.prototype.forEach.call(nodes, function (node) {
                var expiresAt = Date.parse(node.getAttribute('data-expires-at') || '');
                if (isNaN(expiresAt)) {
                    return;
                }

                var remainingMs = expiresAt - now;
                if (remainingMs > 0) {
                    anyActive = true;
                    node.textContent = formatRemaining(Math.ceil(remainingMs / 1000));
                    node.classList.remove('is-expired');
                } else {
                    node.textContent = 'Expired';
                    node.classList.add('is-expired');
                }
            });

            if (anyActive) {
                return;
            }

            disableCheckout();
            if (timer !== null) {
                window.clearInterval(timer);
                timer = null;
            }

            if (inCheckout && !reloaded) {
                reloaded = true;
                var lastReload = 0;
                try {
                    lastReload = Number(window.sessionStorage.getItem(reloadKey) || '0');
                } catch (error) {
                    lastReload = 0;
                }

                if (Date.now() - lastReload > 15000) {
                    try {
                        window.sessionStorage.setItem(reloadKey, String(Date.now()));
                    } catch (error) {

                    }
                    window.setTimeout(function () {
                        window.location.reload();
                    }, 1400);
                }
            }
        }

        timer = window.setInterval(tick, 1000);
        tick();
    }

    

    function initAdminTripForm() {
        var forms = document.querySelectorAll('[data-trip-form]');
        Array.prototype.forEach.call(forms, function (form) {
            var routeSelect = form.querySelector('[data-route-select]');
            var vehicleSelect = form.querySelector('[data-vehicle-type]');
            var fareInput = form.querySelector('[data-fare-input]');

            if (!routeSelect || !vehicleSelect || !fareInput) {
                return;
            }
            if (fareInput.getAttribute('data-autofill') !== 'true') {
                return;
            }

            function applyRouteFare() {
                var option = routeSelect.options[routeSelect.selectedIndex];
                if (!option || option.value === '') {
                    return;
                }

                var busFare = option.getAttribute('data-bus-fare');
                var minibusFare = option.getAttribute('data-minibus-fare');
                var value = vehicleSelect.value === 'MINIBUS' ? minibusFare : busFare;

                if (value !== null && value !== '') {
                    var parsed = parseFloat(value);
                    if (isFinite(parsed)) {
                        fareInput.value = String(parsed);
                    }
                }
            }

            routeSelect.addEventListener('change', applyRouteFare);
            vehicleSelect.addEventListener('change', applyRouteFare);
        });
    }

    

    initNavToggles();
    initFlashMessages();
    initPasswordToggles();
    initPasswordMatch();
    initConfirmForms();
    initBookingForms();
    initSubmitOnce();
    initCopyButtons();
    initHoldCountdowns();
    initAdminTripForm();
})();
