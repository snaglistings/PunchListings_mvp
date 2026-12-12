export default function GoogleSignupResult() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-xl font-semibold">Google registration was not completed</h1>
      <p>If you already have an account, sign in or reset your password. Otherwise review the current policies and try again.</p>
      <a className="text-primary underline" href="/login">Return to sign in</a>
    </main>
  );
}
