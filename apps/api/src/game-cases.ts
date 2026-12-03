type ExhibitKind = 'Chat' | 'File' | 'Log' | 'Note';
type Exhibit = [ExhibitKind, string, string];
type Case = {
  title: string; briefing: string; evidence: [Exhibit, Exhibit, Exhibit, Exhibit];
  cause: string; alternatives: [string, string, string]; reveal: string;
};

// The first exhibit in each case directly establishes the cause. The board shuffles and rekeys the exhibits.
const cases: Case[] = [
  {
    title: 'The wrong demo', briefing: 'At the final rehearsal, the Launch shortcut played last month’s demo. The new video was already approved. What happened?',
    evidence: [
      ['Log', 'Shortcut target', '09:58 · The Launch shortcut resolved to Archive/Demo.mp4. The approved export was in Launch/Demo.mp4.'],
      ['Chat', 'Rehearsal channel', '09:52 · “The projector passed its audio and video check.”'],
      ['File', 'Approved export', 'Launch/Demo.mp4 · Export complete at 09:42. File opens and contains the new ending.'],
      ['Note', 'Presenter’s checklist', '“Open the Launch shortcut on the desktop before the crew joins.”']
    ], cause: 'The shortcut still pointed to the archive.', alternatives: ['The new export was unfinished.', 'The projector replayed a test clip.', 'The presenter received the old video by chat.'],
    reveal: 'The two files shared a filename. The export was ready, but the desktop shortcut still opened the copy in Archive.'
  },
  {
    title: 'The empty welcome desk', briefing: 'A delivery of name badges arrived before the doors opened, but the volunteer at the welcome desk could not find it.',
    evidence: [
      ['Log', 'Delivery scan', '08:20 · One badge box signed for at Hall B’s service entrance. The event is in Hall A.'],
      ['Chat', 'Badge print check', 'The printer counted 68 badges and sealed them together in one box.'],
      ['Note', 'Welcome desk rota', 'Hall A · Two volunteers on duty from 08:15.'],
      ['File', 'Venue map', 'Hall A and Hall B have separate service entrances on different streets.']
    ], cause: 'The box was delivered to Hall B.', alternatives: ['The printer ran out of badges.', 'Nobody was on duty at the welcome desk.', 'The box was split into two shipments.'],
    reveal: 'The signature was real. The delivery scan names Hall B, so the box was waiting at the service entrance of the other hall.'
  },
  {
    title: 'Three pages short', briefing: 'The studio ordered a set of twelve photo proofs. The paper packet looked clean, but it contained only nine.',
    evidence: [
      ['Log', 'Print job', 'Proofs.pdf · 12 pages in file · selected range 1–9 · nine pages printed successfully.'],
      ['File', 'Proofs.pdf', 'Pages 1–12 are present, including the three rooftop photographs.'],
      ['Chat', 'Print desk', '“The paper tray was full and there were no jams this afternoon.”'],
      ['Note', 'Pickup slip', 'One sealed packet collected from the print desk.']
    ], cause: 'The print job selected only pages 1–9.', alternatives: ['The PDF was missing three pages.', 'The printer ran out of paper.', 'Three prints fell out during pickup.'],
    reveal: 'The printer completed exactly what it was asked to do. The selected range excluded the rooftop photographs.'
  },
  {
    title: 'The meeting that moved', briefing: 'Guests arrived for a noon workshop, but the host and equipment were in a different room.',
    evidence: [
      ['Log', 'Room change', '11:38 · Host moved booking from Cedar to Birch. Notice sent to host only. Guest invite still shows Cedar.'],
      ['File', 'Guest invitation', 'Location Cedar · Start 12:00 · Entrance on the second floor.'],
      ['Chat', 'Equipment team', '“The workshop kit is set up and ready before noon.”'],
      ['Note', 'Reception desk', 'Guests showed the original invitation. Each arrived before 12:00.']
    ], cause: 'The room changed without updating the guest invitation.', alternatives: ['Guests read the wrong start time.', 'The equipment team cancelled.', 'The workshop was moved to tomorrow.'],
    reveal: 'The booking changed, but the notification reached only the host. Guests followed the room on their unchanged invitations.'
  },
  {
    title: 'The blue cover', briefing: 'A batch of conference guides came back with a blue cover. The team remembers approving an orange cover.',
    evidence: [
      ['Log', 'Printer upload', '12:15 · Cover-v2-blue.pdf submitted for production. Cover-v3-orange.pdf was not uploaded.'],
      ['File', 'Approval note', 'Cover v3 orange approved by the editor at 11:40.'],
      ['Chat', 'Print queue', '“Today’s sample pages printed orange correctly.”'],
      ['Note', 'Pickup desk', 'Batch label matches the conference guide order number.']
    ], cause: 'The upload used an earlier cover version.', alternatives: ['The orange ink failed.', 'The team collected the wrong order.', 'The blue cover was the final approval.'],
    reveal: 'Production received v2. The orange cover was approved, but it never reached the printer.'
  },
  {
    title: 'The quiet applause', briefing: 'The audience could hear the film clearly. When the credits rolled, the applause track was completely silent.',
    evidence: [
      ['Log', 'Export channels', 'Dialogue and music were exported. The separate applause channel was muted during export.'],
      ['Chat', 'Sound check', '“Main speakers and backup speakers both passed the test.”'],
      ['File', 'Raw recording', 'The source file contains the audience applause from 02:13 to 02:19.'],
      ['Note', 'Screening schedule', 'The file was played from its start through the complete credits.']
    ], cause: 'The applause track was muted in the export.', alternatives: ['The main speakers failed.', 'The credits were skipped.', 'Nobody recorded the applause.'],
    reveal: 'The applause existed as a separate track. With that track muted during export, the film could play normally while the credits remained silent.'
  },
  {
    title: 'The early reminder', briefing: 'The reminder for a 4 p.m. class arrived before lunch. The reminder was supposed to go out one hour before class.',
    evidence: [
      ['Log', 'Calendar export', 'Event time entered as 16:00 Tokyo time. The host intended 16:00 India time.'],
      ['Chat', 'Public announcement', '“Class starts at 4 p.m. India time. We’ll remind you one hour before.”'],
      ['Note', 'Reminder rule', 'Reminders are sent one hour before the calendar event.'],
      ['File', 'Class list', 'The reminder went to all 23 registered participants.']
    ], cause: 'The calendar event used the wrong time zone.', alternatives: ['The reminder went to a different class.', 'The rule was set to remind everyone a day early.', 'The class was cancelled.'],
    reveal: 'The reminder followed the calendar correctly. The calendar entry treated 4 p.m. as Tokyo time.'
  },
  {
    title: 'The missing shortlist', briefing: 'A shared planning board looked empty on a colleague’s screen. The owner could still see six shortlisted ideas.',
    evidence: [
      ['Log', 'Board settings', 'Shared view filter is Score greater than 80. All six shortlisted ideas have scores of 75–80.'],
      ['File', 'Board export', 'Six shortlisted ideas still exist, each with the expected author and title.'],
      ['Chat', 'Team messages', '“I can open the board and read its heading.”'],
      ['Note', 'Sharing settings', 'Both teammates have viewing access to the full board.']
    ], cause: 'The shared view filtered out every shortlisted idea.', alternatives: ['The six ideas were deleted.', 'The colleague only had a screenshot.', 'Viewing access had been revoked.'],
    reveal: 'The ideas still existed. A strict greater-than filter hid every item at or below 80 in the shared view.'
  },
  {
    title: 'The invisible captions', briefing: 'Captions appeared during editing, but people who watched the shared video could not turn them on.',
    evidence: [
      ['Log', 'Upload log', 'Film.mp4 uploaded. The separate captions.vtt file was skipped. The video file contains no embedded captions.'],
      ['File', 'Caption draft', 'captions.vtt · Complete through the closing credits.'],
      ['Chat', 'Preview review', '“The caption text appears at the right times in the editing preview.”'],
      ['Note', 'Video settings', 'The sharing page supports uploaded caption files.']
    ], cause: 'The caption file was left out of the upload.', alternatives: ['The caption draft was unfinished.', 'The player does not support captions.', 'The caption timing made the text disappear.'],
    reveal: 'Editing previewed the local caption file. The shared copy needed that file uploaded separately.'
  },
  {
    title: 'A hundred extra cups', briefing: 'The venue expected forty ceramic cups. The supplier brought one hundred and forty, all charged at the expected unit price.',
    evidence: [
      ['File', 'Purchase order', 'Ceramic cups · Quantity 140. Supplier confirmed and delivered that exact quantity.'],
      ['Chat', 'Event planning', '“Final count is 40 attendees. One cup per person.”'],
      ['Log', 'Loading dock', 'One arrival for this order. No duplicate shipment scan.'],
      ['Note', 'Supplier catalogue', 'Cups can be ordered individually. No fixed bundle size.']
    ], cause: 'The purchase order had the wrong quantity.', alternatives: ['The order arrived twice.', 'The supplier sells cups only in bundles.', 'The venue ordered the wrong product.'],
    reveal: 'The supplier fulfilled the written order. The intended quantity of 40 was typed as 140.'
  },
  {
    title: 'The missing feedback', briefing: 'Five people agreed to complete a survey. The team received their replies in chat, but the survey dashboard showed zero.',
    evidence: [
      ['Log', 'Survey link history', 'The shared link opens the practice form. The dashboard is connected to the separate live form.'],
      ['Chat', 'Participant replies', 'All five participants said they reached a thank-you screen.'],
      ['File', 'Survey invitation', '“Please submit once and let us know when you are done.”'],
      ['Note', 'Dashboard health', 'The live form dashboard is reachable and refreshed successfully.']
    ], cause: 'Participants submitted to the practice form.', alternatives: ['Participants never submitted.', 'The dashboard failed to refresh.', 'The survey asked participants to email their answers.'],
    reveal: 'Both forms had identical questions. The link went to the practice copy, while the team checked the live form.'
  },
  {
    title: 'The runaway poster', briefing: 'A poster fitted perfectly in the layout editor. The exported page cut off the entire bottom line.',
    evidence: [
      ['Log', 'Export dimensions', 'Canvas 1080 × 1440. Export area manually set to 1080 × 1280 from the top of the canvas.'],
      ['File', 'Layout source', 'Last line visible between y=1340 and y=1390.'],
      ['Chat', 'Design review', '“All text is outlined in the approved source file.”'],
      ['Note', 'Image inspection', 'The exported image opens correctly and shows the full width.']
    ], cause: 'The export area cropped the bottom of the poster.', alternatives: ['A missing font removed the line.', 'The file would not open.', 'The team deleted the text in the source.'],
    reveal: 'The bottom line sat below the 1280-pixel export boundary. The source still contained all the text.'
  },
  {
    title: 'The repeated slide', briefing: 'The closing slide appeared twice during a talk. The presenter pressed Next once each time.',
    evidence: [
      ['File', 'Presentation PDF', 'Pages 17 and 18 both contain identical closing slides. Page 16 contains the summary.'],
      ['Log', 'Slide remote', 'Two forward presses recorded, one for each slide change. No repeated signal.'],
      ['Chat', 'Speaker notes', '“I advanced after the summary and then after the first closing slide.”'],
      ['Note', 'Rehearsal settings', 'Slides were opened as pages in a PDF viewer. Autoplay was off.']
    ], cause: 'The exported deck contained two copies of the slide.', alternatives: ['Autoplay restarted the talk.', 'The remote sent duplicate clicks.', 'The presenter opened two separate decks.'],
    reveal: 'The source file itself contained consecutive copies, so two normal presses produced what looked like a repeated event.'
  },
  {
    title: 'The empty stage lights', briefing: 'All the stage lights passed a test. At the start of the show, the welcome scene illuminated the empty side of the stage.',
    evidence: [
      ['File', 'Latest stage plan', 'Revision C moves the speaker lectern to the right. Lighting cue 01 is still marked Revision B, speaker left.'],
      ['Log', 'Light check', 'Fixtures on both sides responded to every test cue.'],
      ['Chat', 'Host', '“I stood at the lectern marked in the printed plan.”'],
      ['Note', 'Cue sheet', 'Welcome scene started at the correct time.']
    ], cause: 'The lighting cue was based on the earlier stage plan.', alternatives: ['The fixtures on the right failed.', 'The host stood away from the lectern.', 'The welcome scene started late.'],
    reveal: 'The equipment did what the cue specified. The lectern moved after that cue was programmed, leaving the old location lit.'
  }
];

export type CasePuzzle = {
  game: 'case-of-the-day'; title: string; briefing: string;
  evidence: { id: string; kind: ExhibitKind; title: string; body: string }[];
  conclusions: { id: string; label: string }[];
};

export function caseForDay(day: string) {
  const index = Math.floor(Date.parse(day) / 86_400_000);
  return cases[((index % cases.length) + cases.length) % cases.length];
}
