import React from "react";

export function CircularZoomMinimap({ percentOfCircle, rotationRadians }: { percentOfCircle: number; rotationRadians: number }) {
  const percent = Math.max(2, Math.min(45, percentOfCircle * 100 * 0.9));
  const style: React.CSSProperties & { "--p": number } = {
    transform: `scale(-1,1) rotate(${(rotationRadians * 180) / Math.PI - percent * 1.8}deg)`,
    "--p": percent
  };
  return (
    <div
      className="circularViewMinimap"
      style={style}
    ></div>
  );
}
