// =========================================
// 設定ファイル（ここだけ書き換えます）
// =========================================

// ① Firebase の設定（必須）
// Firebaseコンソール →「プロジェクトの設定」→「マイアプリ」の firebaseConfig を貼り付けてください。
export const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};

// Realtime Database の中で、このアプリのデータを置く場所（ほかのアプリと混ざらないように）
export const DB_ROOT = "EnLog";

// ② 中継サーバー（GAS）のURL（必須）：…/exec で終わるURL
export const DEFAULT_PROXY_URL = "";
