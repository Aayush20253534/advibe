export function videoSlotError(durationSeconds,slotSeconds){
 if(!Number.isFinite(durationSeconds)||durationSeconds<=0)
  return "This MP4’s length could not be read. Export it again and try another file.";
 return Math.ceil(durationSeconds*1000)>=slotSeconds*1000
  ? `Your video must be shorter than ${slotSeconds} seconds. Shorten it or select a longer slot.`
  : null;
}
