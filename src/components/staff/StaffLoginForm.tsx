"use client";

import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function StaffLoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("founder");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Sign in failed");
      router.replace("/staff");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign in failed");
      setBusy(false);
    }
  };
  return (
    <main className="grid min-h-screen bg-[#f3f0e7] lg:grid-cols-[1.05fr_.95fr]">
      <section className="relative hidden overflow-hidden bg-[#183c30] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <Image
          src="https://images.pexels.com/photos/34484975/pexels-photo-34484975.jpeg?auto=compress&cs=tinysrgb&fit=crop&w=1400&h=1600"
          alt="Hyderabadi biryani"
          fill
          sizes="(min-width: 1024px) 52vw, 100vw"
          loading="eager"
          className="object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#102b22] via-[#173f3577] to-[#173f3533]" />
        <Link href="/" className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-full border border-white/50 font-editorial text-2xl italic">
            A
          </span>
          <span className="font-editorial text-2xl">
            Al-Hameedi{" "}
            <span className="block font-sans text-[.55rem] uppercase tracking-[.25em]">Caterings</span>
          </span>
        </Link>
        <div className="relative">
          <p className="eyebrow text-[#c9ee65]">One founder. Every detail.</p>
          <h1 className="mt-5 max-w-xl font-editorial text-7xl leading-[.9]">
            Your whole kitchen.
            <br />
            <em>In your pocket.</em>
          </h1>
          <p className="mt-6 max-w-md text-sm leading-7 text-white/65">
            Money, menus, purchases, people and every upcoming plate—protected in one calm visual
            workspace.
          </p>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-white/55">
          <ShieldCheck size={16} /> HTTP-only encrypted session · 12-hour sign-in
        </p>
      </section>
      <section className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-12 inline-flex items-center gap-2 text-xs font-bold text-[#667267]">
            <ArrowLeft size={16} /> Back to public website
          </Link>
          <div className="mb-8 lg:hidden">
            <p className="font-editorial text-3xl text-[#173f35]">Al-Hameedi Caterings</p>
          </div>
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-[#dfe9d6] text-[#173f35]">
            <LockKeyhole size={25} />
          </span>
          <p className="eyebrow mt-7 text-[#718071]">Private staff workspace</p>
          <h2 className="mt-3 font-editorial text-5xl text-[#173f35]">Welcome back.</h2>
          <p className="mt-3 text-sm text-[#738073]">
            Sign in to manage today’s dawats and business records.
          </p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <div>
              <label htmlFor="staff-username" className="field-label">
                Username
              </label>
              <span className="relative mt-1 block">
                <UserRound className="absolute left-4 top-4 text-[#788578]" size={17} />
                <input
                  id="staff-username"
                  name="username"
                  autoComplete="username"
                  required
                  className="field pl-11"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </span>
            </div>
            <div>
              <label htmlFor="staff-password" className="field-label">
                Password
              </label>
              <span className="relative mt-1 block">
                <LockKeyhole className="absolute left-4 top-4 text-[#788578]" size={17} />
                <input
                  id="staff-password"
                  name="password"
                  autoComplete="current-password"
                  required
                  type={show ? "text" : "password"}
                  className="field pl-11 pr-12"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  className="absolute right-2 top-1.5 grid h-10 w-10 place-items-center rounded-full text-[#718071]"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}
            <button disabled={busy} className="btn-dark !bg-[#173f35] w-full">
              {busy ? "Opening workspace…" : "Open Staff Portal"}
              <ArrowRight size={17} />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
