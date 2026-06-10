export type IconName =
  | "home"
  | "brain"
  | "relationship"
  | "message"
  | "history"
  | "logout"
  | "admin"
  | "mic"
  | "image"
  | "audio"
  | "layers"
  | "file"
  | "download"
  | "arrow"
  | "back"
  | "check"
  | "refresh";

export function Icon({ name }: { name: IconName }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.8,
  };
  return (
    <svg className="appIcon" viewBox="0 0 24 24" aria-hidden="true">
      {name === "home" ? (
        <>
          <path {...common} d="M4 11.5 12 5l8 6.5" />
          <path {...common} d="M6.5 10.5V19h11v-8.5" />
        </>
      ) : null}
      {name === "brain" ? (
        <>
          <path {...common} d="M9 5.5a3 3 0 0 0-3 3 3 3 0 0 0 .5 5.8A3.2 3.2 0 0 0 10 19h1V6.5A2 2 0 0 0 9 5.5Z" />
          <path {...common} d="M15 5.5a3 3 0 0 1 3 3 3 3 0 0 1-.5 5.8A3.2 3.2 0 0 1 14 19h-1V6.5a2 2 0 0 1 2-1Z" />
          <path {...common} d="M8 10h3M13 10h3M9 14h2M13 14h2" />
        </>
      ) : null}
      {name === "relationship" ? (
        <>
          <path {...common} d="M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
          <path {...common} d="M3.5 19a4.5 4.5 0 0 1 9 0M11.5 19a4.5 4.5 0 0 1 9 0" />
          <path {...common} d="M10.5 11.5h3" />
        </>
      ) : null}
      {name === "message" ? (
        <>
          <path {...common} d="M5 6.5h14v9H9l-4 3v-12Z" />
          <path {...common} d="M8 10h8M8 13h5" />
        </>
      ) : null}
      {name === "history" ? (
        <>
          <path {...common} d="M4 12a8 8 0 1 0 2.3-5.7" />
          <path {...common} d="M4 5v5h5" />
          <path {...common} d="M12 8v4l3 2" />
        </>
      ) : null}
      {name === "logout" ? (
        <>
          <path {...common} d="M10 6H6v12h4" />
          <path {...common} d="M13 8l4 4-4 4M17 12H9" />
        </>
      ) : null}
      {name === "admin" ? (
        <>
          <path {...common} d="M5 18V9M10 18V6M15 18v-5M20 18V8" />
          <path {...common} d="M3.5 18.5h17" />
        </>
      ) : null}
      {name === "mic" ? (
        <>
          <path {...common} d="M12 4a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3Z" />
          <path {...common} d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
        </>
      ) : null}
      {name === "image" ? (
        <>
          <path {...common} d="M5 6h14v12H5z" />
          <path {...common} d="m7.5 16 3.2-4 2.5 3 1.8-2.2 2.5 3.2" />
          <path {...common} d="M8.5 9.5h.1" />
        </>
      ) : null}
      {name === "audio" ? (
        <>
          <path {...common} d="M5 13v-2M9 16V8M13 18V6M17 15V9M21 13v-2" />
        </>
      ) : null}
      {name === "layers" ? (
        <>
          <path {...common} d="m12 4 8 4-8 4-8-4 8-4Z" />
          <path {...common} d="m4 12 8 4 8-4M4 16l8 4 8-4" />
        </>
      ) : null}
      {name === "file" ? (
        <>
          <path {...common} d="M7 4h7l3 3v13H7z" />
          <path {...common} d="M14 4v4h4M9 12h6M9 15h6" />
        </>
      ) : null}
      {name === "download" ? (
        <>
          <path {...common} d="M12 4v10M8.5 10.5 12 14l3.5-3.5" />
          <path {...common} d="M5 18.5h14" />
        </>
      ) : null}
      {name === "arrow" ? (
        <>
          <path {...common} d="M5 12h14M14 7l5 5-5 5" />
        </>
      ) : null}
      {name === "back" ? (
        <>
          <path {...common} d="M19 12H5M10 7l-5 5 5 5" />
        </>
      ) : null}
      {name === "check" ? (
        <>
          <path {...common} d="m5 12 4 4L19 6" />
        </>
      ) : null}
      {name === "refresh" ? (
        <>
          <path {...common} d="M4 12a8 8 0 0 1 13.5-5.8L20 9" />
          <path {...common} d="M20 4v5h-5" />
          <path {...common} d="M20 12a8 8 0 0 1-13.5 5.8L4 15" />
          <path {...common} d="M4 20v-5h5" />
        </>
      ) : null}
    </svg>
  );
}
