import type { ReactNode } from "react";
import Image from "next/image";
import type { LucideIcon } from "lucide-react";
import { Notice } from "./common";

type Content = { children: ReactNode };

export function PageHeading({
  trail,
  title,
  label,
  description,
  actions,
}: {
  trail?: ReactNode;
  title: ReactNode;
  label?: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="bma-ref-heading">
      <div className="bma-ref-heading-copy">
        {trail}
        <h1 aria-label={label}>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="bma-ref-heading-actions">{actions}</div>}
    </div>
  );
}

const grids = {
  metrics: "bma-ref-kpi-grid",
  feature: "bma-ref-dashboard-top",
  records: "bma-ref-dashboard-bottom",
};
export function DashboardGrid({ layout, children }: Content & { layout: keyof typeof grids }) {
  return <div className={grids[layout]}>{children}</div>;
}

export function WithRail({ children, rail, label }: Content & { rail: ReactNode; label: string }) {
  return (
    <div className="bma-ref-campaign-layout">
      <div className="bma-ref-column">{children}</div>
      <aside aria-label={label} className="bma-ref-campaign-sidebar">
        {rail}
      </aside>
    </div>
  );
}

export function ImageCard({
  src,
  alt,
  children,
  priority = false,
}: Content & { src: string; alt: string; priority?: boolean }) {
  return (
    <section className="bma-ref-featured">
      <Image fill preload={priority} alt={alt} sizes="(max-width:740px) 100vw, 55vw" src={src} />
      <div className="bma-ref-featured-content">{children}</div>
    </section>
  );
}

export function DataTable({
  label,
  columns,
  children,
}: Content & { label: string; columns: readonly string[] }) {
  return (
    <div className="bma-ref-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="bma-ref-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function FilterBar({ label, children }: Content & { label: string }) {
  return (
    <div role="group" aria-label={label} className="bma-ref-filterbar">
      {children}
    </div>
  );
}

export function PortalState({
  kind,
  children,
  action,
}: Content & {
  kind: "loading" | "empty" | "unavailable" | "error" | "success";
  action?: ReactNode;
}) {
  if (kind === "error" || kind === "success")
    return (
      <Notice kind={kind}>
        {children} {action}
      </Notice>
    );
  return (
    <div className="bma-ref-empty" role="status" data-state={kind}>
      {children} {action}
    </div>
  );
}

export function Kpi({
  icon: Icon,
  tone,
  label,
  value,
  sub,
}: {
  icon: LucideIcon;
  tone?: "purple" | "green" | "orange";
  label: string;
  value: ReactNode;
  sub: string;
}) {
  return (
    <div className="bma-ref-kpi">
      <div className={"bma-ref-kpi-icon " + (tone ?? "")}>
        <Icon size={23} strokeWidth={2.2} aria-hidden="true" />
      </div>
      <div className="bma-ref-kpi-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{sub}</small>
      </div>
    </div>
  );
}
