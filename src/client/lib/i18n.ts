export type Lang = "en" | "bn";

const en = {
  home: "Home", about: "About", how: "How it works", plans: "Membership", advertisers: "Advertisers", faq: "FAQ", contact: "Contact",
  login: "Log in", register: "Create account", logout: "Log out", dashboard: "Dashboard", get_started: "Get started",
  privacy: "Privacy Policy", terms: "Terms & Conditions", refund: "Refund Policy", responsible: "Responsible Rewards",
  full_name: "Full name", phone: "Phone number", email: "Email address", password: "Password", confirm_password: "Confirm password",
  referral_code: "Referral code (optional)", accept_terms: "I accept the Terms & Conditions and Responsible Rewards Policy",
  identifier: "Email or phone number", remember: "Keep me signed in", forgot: "Forgot password?", reset_password: "Reset password",
  send_code: "Send reset code", code: "6-digit code", new_password: "New password", have_account: "Already have an account?", no_account: "New here?",
  overview: "Overview", watch_ads: "Watch ads", membership: "Membership", wallet: "Wallet", withdrawals: "Withdrawals",
  notifications: "Notifications", support: "Support", profile: "Profile",
  total_earnings: "Total earnings", available_balance: "Available balance", pending_rewards: "Pending rewards", total_withdrawn: "Total withdrawn",
  todays_earnings: "Today's earnings", todays_ads: "Today's ads", active_membership: "Active membership", expires: "Expires",
  welcome: "Welcome back", no_membership: "No active membership", choose_plan: "Choose a plan", per_month: "days",
  daily_ads: "ads per day", buy: "Buy", watch: "Watch ad", reward: "Reward", completed: "Completed", daily_progress: "Daily progress",
  recent_transactions: "Recent transactions", view_all: "View all", earnings_overview: "Earnings (last 14 days)",
  request_withdrawal: "Request withdrawal", method: "Payment method", account_name: "Account holder name", mobile_number: "Mobile number",
  amount: "Amount (৳)", submit: "Submit", cancel: "Cancel", save: "Save changes", status: "Status", date: "Date", type: "Type",
  new_ticket: "New ticket", subject: "Subject", category: "Category", message: "Message", send: "Send", close_ticket: "Close ticket",
  mark_all_read: "Mark all as read", nothing_here: "Nothing here yet", loading: "Loading…", try_again: "Try again",
  disclaimer: "Rewards come only from funded advertiser campaigns and are not guaranteed. Membership is not an investment.",
  credited: "Credited", pending: "Pending", verify_email: "Verify email", verify_phone: "Verify phone", verified: "Verified",
  change_password: "Change password", current_password: "Current password", sessions: "Active sessions", sign_out_session: "Sign out",
  language: "Language", theme: "Theme",
} as const;

export type Key = keyof typeof en;

const bn: Record<Key, string> = {
  home: "হোম", about: "আমাদের সম্পর্কে", how: "কীভাবে কাজ করে", plans: "মেম্বারশিপ", advertisers: "বিজ্ঞাপনদাতা", faq: "প্রশ্নোত্তর", contact: "যোগাযোগ",
  login: "লগইন", register: "অ্যাকাউন্ট খুলুন", logout: "লগআউট", dashboard: "ড্যাশবোর্ড", get_started: "শুরু করুন",
  privacy: "গোপনীয়তা নীতি", terms: "শর্তাবলী", refund: "রিফান্ড নীতি", responsible: "দায়িত্বশীল রিওয়ার্ড নীতি",
  full_name: "পূর্ণ নাম", phone: "মোবাইল নম্বর", email: "ইমেইল ঠিকানা", password: "পাসওয়ার্ড", confirm_password: "পাসওয়ার্ড নিশ্চিত করুন",
  referral_code: "রেফারেল কোড (ঐচ্ছিক)", accept_terms: "আমি শর্তাবলী ও দায়িত্বশীল রিওয়ার্ড নীতি মেনে নিচ্ছি",
  identifier: "ইমেইল বা মোবাইল নম্বর", remember: "লগইন রাখুন", forgot: "পাসওয়ার্ড ভুলে গেছেন?", reset_password: "পাসওয়ার্ড রিসেট",
  send_code: "রিসেট কোড পাঠান", code: "৬ সংখ্যার কোড", new_password: "নতুন পাসওয়ার্ড", have_account: "আগে থেকেই অ্যাকাউন্ট আছে?", no_account: "নতুন?",
  overview: "সারসংক্ষেপ", watch_ads: "বিজ্ঞাপন দেখুন", membership: "মেম্বারশিপ", wallet: "ওয়ালেট", withdrawals: "উত্তোলন",
  notifications: "নোটিফিকেশন", support: "সাপোর্ট", profile: "প্রোফাইল",
  total_earnings: "মোট আয়", available_balance: "ব্যবহারযোগ্য ব্যালেন্স", pending_rewards: "অপেক্ষমাণ পুরস্কার", total_withdrawn: "মোট উত্তোলন",
  todays_earnings: "আজকের আয়", todays_ads: "আজকের বিজ্ঞাপন", active_membership: "সক্রিয় মেম্বারশিপ", expires: "মেয়াদ শেষ",
  welcome: "স্বাগতম", no_membership: "কোনো সক্রিয় মেম্বারশিপ নেই", choose_plan: "প্ল্যান বেছে নিন", per_month: "দিন",
  daily_ads: "টি বিজ্ঞাপন প্রতিদিন", buy: "কিনুন", watch: "বিজ্ঞাপন দেখুন", reward: "পুরস্কার", completed: "সম্পন্ন", daily_progress: "দৈনিক অগ্রগতি",
  recent_transactions: "সাম্প্রতিক লেনদেন", view_all: "সব দেখুন", earnings_overview: "আয় (গত ১৪ দিন)",
  request_withdrawal: "উত্তোলনের অনুরোধ", method: "পেমেন্ট মাধ্যম", account_name: "অ্যাকাউন্টধারীর নাম", mobile_number: "মোবাইল নম্বর",
  amount: "পরিমাণ (৳)", submit: "জমা দিন", cancel: "বাতিল", save: "সংরক্ষণ করুন", status: "অবস্থা", date: "তারিখ", type: "ধরন",
  new_ticket: "নতুন টিকেট", subject: "বিষয়", category: "বিভাগ", message: "বার্তা", send: "পাঠান", close_ticket: "টিকেট বন্ধ করুন",
  mark_all_read: "সব পঠিত করুন", nothing_here: "এখনও কিছু নেই", loading: "লোড হচ্ছে…", try_again: "আবার চেষ্টা করুন",
  disclaimer: "পুরস্কার শুধুমাত্র অর্থায়িত বিজ্ঞাপন ক্যাম্পেইন থেকে আসে এবং নিশ্চিত নয়। মেম্বারশিপ কোনো বিনিয়োগ নয়।",
  credited: "যোগ হয়েছে", pending: "অপেক্ষমাণ", verify_email: "ইমেইল যাচাই", verify_phone: "ফোন যাচাই", verified: "যাচাইকৃত",
  change_password: "পাসওয়ার্ড পরিবর্তন", current_password: "বর্তমান পাসওয়ার্ড", sessions: "সক্রিয় সেশন", sign_out_session: "সাইন আউট",
  language: "ভাষা", theme: "থিম",
};

export const dictionaries: Record<Lang, Record<Key, string>> = { en, bn };
