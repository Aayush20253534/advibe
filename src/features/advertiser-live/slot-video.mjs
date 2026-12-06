export function videoSlotError(durationSeconds,slotSeconds){
 if(!Number.isFinite(durationSeconds)||durationSeconds<=0)
  return "This MP4’s length could not be read. Export it again and try another file.";
 return durationSeconds>slotSeconds
  ? `This video is longer than your ${slotSeconds}-second slot. Shorten it or select a longer slot.`
  : null;
}
