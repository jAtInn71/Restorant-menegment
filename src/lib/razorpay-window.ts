type RazorpayWindow = { Razorpay?: new (options: Record<string, unknown>) => { open: () => void } };

/** Opens Razorpay's own payment window. Card and UPI details are typed there and never reach this app. */
export async function openRazorpay(options: Record<string, unknown>) {
  if (!(window as RazorpayWindow).Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        reject(new Error("The payment window could not be loaded"));
      };
      document.body.append(script);
    });
  }
  new (window as RazorpayWindow).Razorpay!(options).open();
}
