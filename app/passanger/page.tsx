import Link from "next/link";
import PassengerPage from "@/app/page";

export default function AdminPassengerPage() {
  return (
    <div className="portal">
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" href="/admin" aria-label="Admin dashboard">
            <span className="brand-mark"><span /></span>
            <span><strong>Menaheriya</strong><small>Admin</small></span>
          </Link>
          <nav className="primary-nav" aria-label="Main navigation">
            <Link className="nav-link" href="/admin">My dashboard</Link>
            <Link className="nav-link active" href="/passanger">Passenger view</Link>
          </nav>
        </div>
      </header>
      <PassengerPage />
    </div>
  );
}