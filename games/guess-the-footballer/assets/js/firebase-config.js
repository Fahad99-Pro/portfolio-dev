/**
 * GUESS THE FOOTBALLER — Firebase web configuration template.
 *
 * HOW TO FILL THIS IN (beginner friendly):
 * 1. Go to https://console.firebase.google.com → your project → Project settings (gear icon)
 * 2. Scroll to "Your apps" → add a Web app (</> icon) if you don't have one.
 * 3. Copy the values of the `firebaseConfig` object it shows you into the placeholders below.
 *
 * SECURITY NOTE: These values are a PUBLIC web configuration (they ship inside every
 * browser bundle of your site). They are NOT service-account secrets and cannot, by
 * themselves, grant admin access. Real security comes from Firestore Security Rules
 * (see firebase/firestore.rules) and the admin allowlist (see README.md, step 5).
 * NEVER put a service-account JSON or Admin SDK private key anywhere in this project.
 */

export const firebaseConfig = {

  apiKey: "AIzaSyBuirlfgKaGjP-JZaC0Etke3HvFc03R74U",

  authDomain: "guess-the-footballer-a7c3c.firebaseapp.com",

  projectId: "guess-the-footballer-a7c3c",

  storageBucket: "guess-the-footballer-a7c3c.firebasestorage.app",

  messagingSenderId: "341765412240",

  appId: "1:341765412240:web:4741f40a16ef24f6774f15",

  measurementId: "G-WKQV8K8T65"

};


/** True when every placeholder has been replaced with a real value. */
export const IS_FIREBASE_CONFIGURED = (
  typeof firebaseConfig.apiKey === "string" &&
  firebaseConfig.apiKey.startsWith("AIza") &&
  firebaseConfig.projectId !== "YOUR_PROJECT_ID" &&
  firebaseConfig.appId !== "YOUR_APP_ID"
);

/** CDN entry points for the Firebase modular Web SDK (loaded dynamically, only when configured). */
export const FIREBASE_SDK = {
  app: "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js",
  auth: "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js",
  firestore: "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js"
};
