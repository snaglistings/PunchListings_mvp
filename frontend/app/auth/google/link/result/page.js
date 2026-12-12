export default function GoogleLinkResult() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-xl font-semibold">Google account linking was not completed</h1>
      <p>Return to account settings and retry. Your existing sign-in methods were not changed.</p>
      <a className="text-primary underline" href="/">Return home</a>
    </main>
  );
}
