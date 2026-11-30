const axios = require('axios');
const ical = require('node-ical');
const { entBaseUrl, planningIcsPath } = require('../config');

const MAX_REQUEST_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 15_000;

function isRetryablePlanningError(error) {
  const retryableCodes = ['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN'];
  return retryableCodes.includes(error.code)
    || (error.response && error.response.status >= 500);
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function requestPlanningIcs(url, attempt = 1) {
  try {
    return await axios.get(url, {
      responseType: 'text',
      timeout: REQUEST_TIMEOUT_MS,
    });
  } catch (error) {
    if (attempt >= MAX_REQUEST_ATTEMPTS || !isRetryablePlanningError(error)) throw error;
    await wait(1000 * attempt);
    return requestPlanningIcs(url, attempt + 1);
  }
}

/**
 * Récupère et parse le flux ICS de l'emploi du temps d'un utilisateur.
 * L'identifiant ISEN doit être au format prenom.nom (celui saisi via /login).
 */
async function fetchPlanning(isenUsername) {
  const path = planningIcsPath.replace('{username}', encodeURIComponent(isenUsername));
  const url = new URL(path, `${entBaseUrl}/`).toString();
  const response = await requestPlanningIcs(url);
  const events = ical.sync.parseICS(response.data);

  return Object.values(events)
    .filter((event) => event.type === 'VEVENT')
    .sort((a, b) => new Date(a.start) - new Date(b.start));
}

module.exports = { fetchPlanning, isRetryablePlanningError };
