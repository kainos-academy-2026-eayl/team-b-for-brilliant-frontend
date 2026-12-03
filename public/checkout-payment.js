(function () {
    var form = document.getElementById('payment-form');
    var button = document.getElementById('submit-payment');
    var message = document.getElementById('payment-message');

    var stripe = Stripe(form.dataset.publishableKey);
    var elements = stripe.elements({ clientSecret: form.dataset.clientSecret });
    var paymentElement = elements.create('payment');
    paymentElement.mount('#payment-element');
    paymentElement.on('ready', function () {
        button.disabled = false;
    });

    form.addEventListener('submit', async function (event) {
        event.preventDefault();
        button.disabled = true;
        message.hidden = true;

        var result = await stripe.confirmPayment({
            elements: elements,
            confirmParams: {
                return_url: new URL(form.dataset.returnUrl, window.location.origin).href,
            },
        });

        // Only reached when the payment fails; on success Stripe redirects to return_url
        message.textContent = result.error.message || 'Your payment could not be completed.';
        message.hidden = false;
        button.disabled = false;
    });
})();
