const heroVideoUrl =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260314_131748_f2ca2a28-fed7-44c8-b9a9-bd9acdd5ec31.mp4";

export function VideoBackground() {
  return (
    <video
      className="videoBackground"
      autoPlay
      loop
      muted
      playsInline
      preload="metadata"
      poster="/brand/shadowlogic-hero-chess.webp"
      aria-hidden="true"
      data-ops-ignore="true"
    >
      <source src={heroVideoUrl} type="video/mp4" data-ops-ignore="true" />
    </video>
  );
}
