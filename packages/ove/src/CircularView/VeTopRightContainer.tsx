import React from "react";

export function VeTopRightContainer({ fullScreen, children }: React.PropsWithChildren<{ fullScreen?: boolean }>) {
  return (
    <div
      style={fullScreen ? { right: 65, top: 10 } : {}}
      className="veTopRightContainer"
    >
      {children}
    </div>
  );
}
