const axios = require('axios');
const { entBaseUrl, entLoginUrl, entGradesUrl } = require('../config');

function mergeCookies(existingCookies, setCookies = []) {
  const cookies = new Map();
  for (const cookie of String(existingCookies || '').split(';')) {
    const pair = cookie.trim();
    const separator = pair.indexOf('=');
    if (separator > 0) cookies.set(pair.slice(0, separator), pair);
  }
  for (const setCookie of setCookies) {
    const pair = String(setCookie).split(';')[0].trim();
    const separator = pair.indexOf('=');
    if (separator > 0) cookies.set(pair.slice(0, separator), pair);
  }
  return [...cookies.values()].join('; ');
}

function getViewState(html) {
  const match = String(html).match(/<input[^>]+name=["']javax\.faces\.ViewState["'][^>]+value=["']([^"']+)["']/i)
    || String(html).match(/<input[^>]+value=["']([^"']+)["'][^>]+name=["']javax\.faces\.ViewState["']/i);
  return match ? match[1] : '';
}

function isLoginRejected(response, cookies) {
  const location = String(response?.headers?.location || '');
  if (/\/faces\/Login\.xhtml|\/login(?:[?]|$)/i.test(location)) return true;
  const html = String(response?.data || '');
  return /id=["']formulaireSpring["']|name=["']username["']/.test(html);
}

/**
 * Teste des identifiants ISEN en tentant une vraie connexion sur l'ENT.
 *
 * IMPORTANT : la détection succès/échec ci-dessous est un POINT DE DÉPART.
 * Le comportement exact du serveur (code retourné, header de redirection,
 * contenu renvoyé en cas d'échec) doit être vérifié via les DevTools
 * (onglet Network, en se connectant manuellement) puis ajusté ici si besoin.
 * Une connexion réussie pose un cookie de session JSESSIONID.
 */
async function testLogin(username, password) {
  try {
    const session = await createEntSession(username, password);
    return { success: true, session };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function createEntSession(username, password) {
  let cookies = '';
  const loginPage = await axios.get(new URL('/faces/Login.xhtml', `${entBaseUrl}/`).toString(), {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    timeout: 20000,
    maxRedirects: 0,
    validateStatus: (status) => status >= 200 && status < 400,
  });
  cookies = mergeCookies(cookies, loginPage.headers['set-cookie']);

  const authResponse = await axios.post(
    entLoginUrl,
    new URLSearchParams({ username, password }).toString(),
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: cookies,
        'User-Agent': 'Mozilla/5.0',
      },
      timeout: 20000,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 400,
    }
  );
  cookies = mergeCookies(cookies, authResponse.headers['set-cookie']);

  if (!cookies.includes('JSESSIONID') || isLoginRejected(authResponse, cookies)) {
    const error = new Error('ENT rejected the saved username or password');
    error.code = 'ENT_AUTHENTICATION_FAILED';
    throw error;
  }

  return { cookies, viewState: '' };
}

async function logoutEntSession(session) {
  if (!session?.cookies) return;
  try {
    const page = await axios.get(entGradesUrl, {
      headers: { Cookie: session.cookies, 'User-Agent': 'Mozilla/5.0' },
      timeout: 20000,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 400,
    });
    const viewState = getViewState(page.data || '');
    await axios.post(entGradesUrl, new URLSearchParams({
      form: 'form',
      'form:headerSubview:j_idt41': 'form:headerSubview:j_idt41',
      'javax.faces.partial.ajax': 'true',
      'javax.faces.source': 'form:headerSubview:j_idt41',
      'javax.faces.partial.execute': 'form',
      'javax.faces.partial.render': '@all',
      'javax.faces.ViewState': viewState,
    }).toString(), {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Faces-Request': 'partial/ajax',
        Cookie: session.cookies,
        'User-Agent': 'Mozilla/5.0',
      },
      timeout: 20000,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 400,
    });
  } catch {
    // The session cookie will expire naturally; logout is best-effort.
  }
}

module.exports = {
  testLogin,
  createEntSession,
  logoutEntSession,
  mergeCookies,
  getViewState,
};
