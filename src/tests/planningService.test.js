const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');

const { fetchPlanning } = require('../services/planningService');

const calendar = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:planning-test',
  'DTSTAMP:20261010T000000Z',
  'DTSTART:20261011T090000Z',
  'DTEND:20261011T100000Z',
  'SUMMARY:Cours de test',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('fetchPlanning retries a reset connection and returns the ICS events', async () => {
  const originalGet = axios.get;
  const calls = [];
  axios.get = async (...args) => {
    calls.push(args);
    if (calls.length === 1) {
      const error = new Error('read ECONNRESET');
      error.code = 'ECONNRESET';
      throw error;
    }
    return { data: calendar };
  };

  try {
    const events = await fetchPlanning('student.name');

    assert.equal(calls.length, 2);
    assert.match(calls[0][0], /student\.name\.ics$/);
    assert.equal(calls[0][1].timeout, 15_000);
    assert.equal(events.length, 1);
    assert.equal(events[0].summary, 'Cours de test');
  } finally {
    axios.get = originalGet;
  }
});

test('fetchPlanning does not retry non-transient HTTP errors', async () => {
  const originalGet = axios.get;
  let calls = 0;
  axios.get = async () => {
    calls += 1;
    const error = new Error('Request failed with status code 401');
    error.response = { status: 401 };
    throw error;
  };

  try {
    await assert.rejects(fetchPlanning('student.name'), /status code 401/);
    assert.equal(calls, 1);
  } finally {
    axios.get = originalGet;
  }
});
