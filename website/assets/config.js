// Public site configuration. Everything here is safe to publish: the Supabase
// anon key is the same public key shipped inside the app, and the only call
// the site makes (get_circle_invite_preview) is granted to anon on purpose.
window.MYKONNECT = {
  supabaseUrl: 'https://ssfzfqtginfqebmklhcz.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNzZnpmcXRnaW5mcWVibWtsaGN6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYyNTA3NTQsImV4cCI6MjA5MTgyNjc1NH0.mT1kOeOg4YrWRXsJVNLezyWTitofrK5NQrC5CmBxNbo',
  // TestFlight public link during beta, App Store URL after launch.
  // While empty, "Get the app" buttons become "Request beta access" emails.
  appDownloadUrl: '',
  appScheme: 'myconnect',
  supportEmail: 'support@mykonnect-app.com',
};
