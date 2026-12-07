/** Keep paid playback running if a browser disallows sound after Start playback. */
export async function playScreenVideo(
  video: Pick<HTMLMediaElement,"play"|"muted">,
  isCurrent: () => boolean,
  onSoundBlocked: () => void,
) {
  if (!isCurrent()) return;
  try {
    await video.play();
  } catch (reason) {
    if (!isCurrent()) return;
    if (video.muted || typeof reason !== "object" || !reason || !("name" in reason) || reason.name !== "NotAllowedError") throw reason;
    video.muted = true;
    onSoundBlocked();
    await video.play();
  }
}
