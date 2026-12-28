'use strict';

/** The schedule switches a page that is already open. Takes up to about 90 seconds. */
module.exports = async (t) => {
  const page = await t.openPage('light');
  const popup = await t.openPopup('a.test');
  const alarmCount = () => t.worker.eval('chrome.alarms.getAll().then(alarms => alarms.length)');
  const time = (date) => [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
  const isActive = (classes) => classes.includes('dimmer-active');

  // Leave enough time for the "before start" checks
  const secondsLeft = 60 - new Date().getSeconds();
  if (secondsLeft < 10) await t.sleep(secondsLeft * 1000);
  const start = new Date(Date.now() + 60 * 1000);
  const end = new Date(Date.now() + 2 * 60 * 60 * 1000);
  await t.set({ activationMode: 'schedule', scheduleStart: time(start), scheduleEnd: time(end) });

  await t.eventually('page is off before the start time', () => page.classes(), c => !isActive(c), 2000);
  await t.eventually('popup shows the start time', () => popup.eval('siteStatus.textContent'),
    text => text === `Starts at ${time(start)}`, 2000);
  await t.eventually('alarms are set for the badge', alarmCount, n => n === 2, 2000);

  start.setSeconds(0, 0);
  await t.eventually('open page switches on at the start time', () => page.classes(), isActive,
    start - Date.now() + 25000);

  await t.reset();
  await t.eventually('alarms are cleared with the schedule', alarmCount, n => n === 0);
};
