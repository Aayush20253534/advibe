"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Bike, BusFront, CarFront, Check, Info } from "lucide-react";

type VehicleKey = "bike" | "auto" | "car";

const vehicles = [
  {
    key: "bike" as const,
    name: "Bike",
    icon: Bike,
    image: "/images/guides/refresh/detail-bike-portrait.webp",
    alt: "Illustrative portrait ad screen on a rider’s wearable backpack",
    description: "A vertical screen on the rider’s wearable backpack.",
    points: [
      "Two-wheeler in good condition",
      "Portrait screen on the wearable backpack",
      "Earnings depend on assigned campaigns",
    ],
  },
  {
    key: "auto" as const,
    name: "Auto rickshaw",
    icon: BusFront,
    image: "/images/guides/refresh/detail-auto.webp",
    alt: "Concept of a passenger-facing screen inside an auto rickshaw",
    description: "A passenger-facing interior screen concept; availability is not confirmed.",
    points: [
      "Auto in good working condition",
      "Interior installation subject to approval",
      "Verification required before assignments",
    ],
  },
  {
    key: "car" as const,
    name: "Car",
    icon: CarFront,
    image: "/images/guides/refresh/detail-car.webp",
    alt: "Illustrative ad display on the back of a car’s front headrest",
    description: "A screen seen by passengers during their journey.",
    points: [
      "Eligible taxi or passenger vehicle",
      "Approved screen placement and installation",
      "Earnings linked to eligible campaigns",
    ],
  },
];

export function DriverVehicleTabs() {
  const [current, setCurrent] = React.useState<VehicleKey>("bike");
  const selected = vehicles.find((vehicle) => vehicle.key === current) ?? vehicles[0]!;

  return (
    <div className="bma-driver-vehicle-layout">
      <div className="bma-driver-vehicle-choice">
        <div className="bma-driver-vehicle-tabs" role="group" aria-label="Vehicle type">
          {vehicles.map(({ key, name, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={current === key}
              onClick={() => setCurrent(key)}
              className="bma-driver-vehicle-tab"
            >
              <Icon aria-hidden="true" />
              {name}
            </button>
          ))}
        </div>

        <div className="bma-driver-vehicle-preview" aria-live="polite">
          <div className="bma-driver-vehicle-photo">
            <Image
              key={selected.key}
              src={selected.image}
              alt={selected.alt}
              fill
              sizes="(max-width: 700px) 82vw, (max-width: 1100px) 40vw, 30vw"
            />
          </div>
          <div className="bma-driver-vehicle-description">
            <h3>{selected.name}</h3>
            <p>
              {selected.description}
              <small>The image shows a placement concept.</small>
            </p>
            <ul>
              {selected.points.map((point) => (
                <li key={point}>
                  <Check aria-hidden="true" />
                  {point}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <aside className="bma-driver-earn-card" aria-labelledby="driver-earn-title">
        <h3 id="driver-earn-title">What you can earn</h3>
        <p>
          Earnings depend on your vehicle, your routes in the pilot city, the campaigns assigned to
          your screen, how long the screen is online and your partner agreement.
        </p>
        <div className="bma-driver-earn-note">
          <Info aria-hidden="true" />
          <span>
            BlinkMyAd does not publish a guaranteed monthly amount. You see the confirmed rate in
            your agreement before you sign.
          </span>
        </div>
        <Link href="/signup?role=driver" className="bma-driver-earn-button">
          Apply as a driver partner <ArrowUpRight aria-hidden="true" />
        </Link>
      </aside>
    </div>
  );
}
