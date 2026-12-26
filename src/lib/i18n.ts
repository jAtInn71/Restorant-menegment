// Texts for guests in their own language. The English text itself is the key,
// so the pages stay readable and a missing translation still shows English.
// To add a language: name it in LANGUAGES and give it a list like `hi`.
// Dish names, descriptions and addresses are shown as the restaurant typed them.

export const LANGUAGES = { en: "English", hi: "हिन्दी" } as const;
export type Language = keyof typeof LANGUAGES;
export const LANGUAGE_COOKIE = "language";
export const isLanguage = (value: unknown): value is Language => typeof value === "string" && Object.hasOwn(LANGUAGES, value);

const hi = {
  // Header
  "Book a table": "टेबल बुक करें",
  "My Orders": "मेरे ऑर्डर",
  Cart: "कार्ट",
  "Log in": "लॉग इन",
  "Log out": "लॉग आउट",
  "You are ordering for table {table}": "आप टेबल {table} के लिए ऑर्डर कर रहे हैं",
  "Not my table": "यह मेरी टेबल नहीं है",
  "Please wait...": "कृपया रुकिए...",
  "This did not go through. Check the connection and try again.": "यह नहीं हो पाया। इंटरनेट देखें और फिर कोशिश करें।",
  // Menu
  "Choose your dishes and order from here.": "अपनी पसंद के व्यंजन चुनें और यहीं से ऑर्डर करें।",
  "Not taking online orders right now. Please order at the counter.": "अभी ऑनलाइन ऑर्डर बंद हैं। कृपया काउंटर पर ऑर्डर करें।",
  Categories: "श्रेणियाँ",
  All: "सभी",
  "More dishes": "और व्यंजन",
  "No dishes here yet": "यहाँ अभी कोई व्यंजन नहीं है",
  "Check back soon.": "थोड़ी देर बाद फिर देखें।",
  "from {price}": "{price} से",
  Added: "जुड़ गया",
  Choose: "चुनें",
  "Add to cart": "कार्ट में डालें",
  Size: "साइज़",
  "(choose at least {min}, up to {max})": "(कम से कम {min}, ज़्यादा से ज़्यादा {max} चुनें)",
  "(up to {max})": "(ज़्यादा से ज़्यादा {max})",
  "Note for the kitchen": "रसोई के लिए सूचना",
  "e.g. less spicy": "जैसे: कम तीखा",
  Cancel: "रहने दें",
  "Add {price}": "जोड़ें {price}",
  // Cart
  "Your cart is empty": "आपका कार्ट खाली है",
  "Add some dishes from the menu to get started.": "शुरू करने के लिए मेनू से व्यंजन चुनें।",
  "Browse menu": "मेनू देखें",
  "Your cart": "आपका कार्ट",
  "Clear cart": "कार्ट खाली करें",
  Remove: "हटाएँ",
  "Proceed to checkout": "आगे बढ़ें",
  Subtotal: "उप-योग",
  Delivery: "डिलीवरी",
  "Tax (included)": "टैक्स (शामिल)",
  Tax: "टैक्स",
  "Round off": "राउंड ऑफ",
  Total: "कुल",
  Discount: "छूट",
  // Checkout
  "Not taking online orders right now": "अभी ऑनलाइन ऑर्डर बंद हैं",
  "Please order at the counter.": "कृपया काउंटर पर ऑर्डर करें।",
  "Your order for table {table}": "टेबल {table} के लिए आपका ऑर्डर",
  Outlet: "शाखा",
  "How do you want it?": "ऑर्डर कैसे चाहिए?",
  "I pick it up": "मैं खुद ले जाऊँगा/जाऊँगी",
  "Bring it to me": "घर पर पहुँचाएँ",
  "You pick it up at the restaurant.": "ऑर्डर आपको रेस्टोरेंट से लेना होगा।",
  "Sitting at a table? Scan the QR code on it to order there.": "टेबल पर बैठे हैं? वहीं ऑर्डर करने के लिए टेबल का QR कोड स्कैन करें।",
  "Your name": "आपका नाम",
  "Your name (optional)": "आपका नाम (ज़रूरी नहीं)",
  "Phone number": "फ़ोन नंबर",
  "Phone number (optional)": "फ़ोन नंबर (ज़रूरी नहीं)",
  "Your area": "आपका इलाका",
  "Choose your area": "अपना इलाका चुनें",
  "Delivery {price}": "डिलीवरी {price}",
  "Free delivery": "डिलीवरी मुफ़्त",
  "free from {price}": "{price} से मुफ़्त",
  "Smallest order {price}": "कम से कम {price} का ऑर्डर",
  "Full address": "पूरा पता",
  "House, street, landmark": "मकान, गली, पास की जगह",
  "Add {price} more to order a delivery to {area}.": "{area} में डिलीवरी के लिए {price} का और ऑर्डर करें।",
  "Place order": "ऑर्डर करें",
  "Could not place your order. Check your connection and try again.": "ऑर्डर नहीं हो पाया। इंटरनेट देखें और फिर कोशिश करें।",
  // Orders
  "My orders": "मेरे ऑर्डर",
  "No orders yet": "अभी कोई ऑर्डर नहीं",
  "Your past orders will show up here.": "आपके पुराने ऑर्डर यहाँ दिखेंगे।",
  "Order {number}": "ऑर्डर {number}",
  Pending: "मिल गया",
  Preparing: "बन रहा है",
  Ready: "तैयार",
  Completed: "पूरा हुआ",
  Cancelled: "रद्द",
  Received: "मिल गया",
  Done: "पूरा हुआ",
  "On the way": "रास्ते में",
  Delivered: "पहुँच गया",
  "Delivery to {address}": "डिलीवरी: {address}",
  "You pick it up": "आप खुद लेंगे",
  "Table {table}": "टेबल {table}",
  "This order was cancelled.": "यह ऑर्डर रद्द हो गया।",
  "Placed {time}": "ऑर्डर का समय: {time}",
  "Your payment of {amount} was not needed any more.": "आपके {amount} के भुगतान की ज़रूरत नहीं रही।",
  "We sent it back. It arrives within 5 to 7 working days.": "हमने पैसे वापस भेज दिए हैं। 5 से 7 कामकाजी दिनों में मिल जाएँगे।",
  "We are sending it back to you.": "हम पैसे वापस भेज रहे हैं।",
  "Your money was given back.": "आपके पैसे वापस कर दिए गए।",
  "Still to pay: {amount}.": "बाकी भुगतान: {amount}।",
  "Not paid yet.": "अभी भुगतान नहीं हुआ।",
  "Please pay the driver.": "कृपया डिलीवरी वाले को भुगतान करें।",
  "Please pay at the counter.": "कृपया काउंटर पर भुगतान करें।",
  "Pay now, or pay the driver.": "अभी भुगतान करें, या डिलीवरी वाले को दें।",
  "Pay now, or pay at the counter.": "अभी भुगतान करें, या काउंटर पर दें।",
  "Paid. Thank you!": "भुगतान हो गया। धन्यवाद!",
  "View bill": "बिल देखें",
  "View summary": "ऑर्डर का सार देखें",
  "Download PDF": "PDF डाउनलोड करें",
  "Pay {amount} (test, no real money)": "{amount} दें (टेस्ट, असली पैसे नहीं)",
  "Pay {amount} now": "अभी {amount} दें",
  "Please try again": "कृपया फिर कोशिश करें",
  "Your payment is being checked. This page updates by itself in a few minutes.":
    "आपके भुगतान की जाँच हो रही है। यह पेज कुछ मिनटों में अपने आप बदल जाएगा।",
  // Points
  "You have {points} points.": "आपके पास {points} पॉइंट हैं।",
  "Use {points} points, {amount} off": "{points} पॉइंट इस्तेमाल करें, {amount} की छूट",
  "You use {points} points on this order.": "इस ऑर्डर पर आप {points} पॉइंट इस्तेमाल कर रहे हैं।",
  "Do not use points": "पॉइंट इस्तेमाल न करें",
  "This order gives {points} points once it is paid.": "भुगतान के बाद इस ऑर्डर पर {points} पॉइंट मिलेंगे।",
  "Log in with this phone number to see and use your points.": "अपने पॉइंट देखने और इस्तेमाल करने के लिए इसी फ़ोन नंबर से लॉग इन करें।",
  // Booking
  "No online bookings right now": "अभी ऑनलाइन बुकिंग बंद है",
  "Please call {phone}.": "कृपया {phone} पर फ़ोन करें।",
  "Please ask the restaurant.": "कृपया रेस्टोरेंट से पूछें।",
  Day: "दिन",
  People: "लोग",
  "Show times": "समय देखें",
  "No more times on this day": "इस दिन और समय नहीं है",
  "Please choose another day.": "कृपया कोई और दिन चुनें।",
  "1 person": "1 व्यक्ति",
  "{people} people": "{people} लोग",
  Book: "बुक करें",
  Time: "समय",
  "Waiting list": "प्रतीक्षा सूची",
  "We have no free table for {people} on this day. You can go on the waiting list, or call us.":
    "इस दिन {people} लोगों के लिए कोई टेबल खाली नहीं है। आप प्रतीक्षा सूची में नाम दे सकते हैं, या हमें फ़ोन करें।",
  "Anything we should know? (optional)": "कुछ बताना चाहेंगे? (ज़रूरी नहीं)",
  "Birthday, high chair": "जन्मदिन, बच्चे की कुर्सी",
  "You are on the waiting list": "आप प्रतीक्षा सूची में हैं",
  "Your table is booked": "आपकी टेबल बुक हो गई",
  "Enjoy your meal": "भोजन का आनंद लें",
  "Thank you for your visit": "आने के लिए धन्यवाद",
  "This booking was cancelled": "यह बुकिंग रद्द हो गई",
  "This booking is over": "यह बुकिंग समाप्त हो गई",
  "There is no free table yet. If one becomes free, this page changes and we tell you. Please come only then.":
    "अभी कोई टेबल खाली नहीं है। खाली होने पर यह पेज बदलेगा और हम आपको बताएँगे। कृपया तभी आएँ।",
  "Leave the waiting list": "प्रतीक्षा सूची से हटें",
  "Cancel my booking": "मेरी बुकिंग रद्द करें",
  "Cancel this booking?": "यह बुकिंग रद्द करें?",
  "Questions? Call {phone}.": "कोई सवाल? {phone} पर फ़ोन करें।",
  // Messages of the server that guests meet most
  "Name is required": "नाम लिखें",
  "Please enter a valid 10-digit phone number": "कृपया 10 अंकों का सही फ़ोन नंबर लिखें",
  "Enter your full address": "अपना पूरा पता लिखें",
  "Please scan the QR code on your table again": "कृपया अपनी टेबल का QR कोड फिर स्कैन करें",
  "A dish in the order is no longer available": "ऑर्डर का एक व्यंजन अब उपलब्ध नहीं है",
  "Too many tries. Please wait a few minutes and try again": "बहुत बार कोशिश हुई। कृपया कुछ मिनट रुककर फिर कोशिश करें",
  "Choose one of the times shown": "दिए गए समय में से एक चुनें",
  "This time is already over": "यह समय निकल चुका है",
  "This time is too soon. Please call us or choose a later one": "यह समय बहुत जल्दी है। कृपया फ़ोन करें या बाद का समय चुनें",
  "There is already a booking with this phone number around that time": "इस फ़ोन नंबर से उस समय के आसपास पहले से बुकिंग है",
} satisfies Record<string, string>;

export type Text = keyof typeof hi;
const TRANSLATIONS: Record<Exclude<Language, "en">, Record<string, string>> = { hi };

export function translator(language: Language) {
  const say = (text: string, values: Record<string, string | number> = {}) => {
    const found = language !== "en" && Object.hasOwn(TRANSLATIONS[language], text) ? TRANSLATIONS[language][text] : text;
    return found.replace(/\{(\w+)\}/g, (all, name: string) => (Object.hasOwn(values, name) ? String(values[name]) : all));
  };
  return {
    language,
    /** For dates; numbers and money stay as they are used in India. */
    locale: `${language}-IN`,
    /** A text of ours. The type makes sure that it is in the list. */
    t: (text: Text, values?: Record<string, string | number>) => say(text, values),
    /** A text that comes from elsewhere, such as an error message. Unknown ones stay English. */
    any: (text: string) => say(text),
  };
}
