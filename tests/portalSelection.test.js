import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('--- PORTAL SELECTION: TWO CORE PORTALS INTEGRITY ---', async (t) => {
  const portalSelectPath = path.resolve(process.cwd(), 'src/pages/PortalSelectPage.jsx');
  assert.ok(fs.existsSync(portalSelectPath), 'src/pages/PortalSelectPage.jsx must exist');

  const content = fs.readFileSync(portalSelectPath, 'utf8');

  await t.test('1. Core participant and championship admin portal routes present', () => {
    assert.match(content, /handleSelect\('\/participant'\)/, 'Participant portal route must be present');
    assert.match(content, /ENTER PARTICIPANT PORTAL/, 'Participant portal button must be present');
    assert.match(content, /handleSelect\('\/admin'\)/, 'Admin portal route must be present');
    assert.match(content, /ACCESS ADMIN PORTAL/, 'Admin portal button must be present');
  });

  await t.test('2. Guess Who references completely removed from portal selection', () => {
    assert.ok(!content.includes('/admin/guess-who'), 'Must NOT contain /admin/guess-who');
    assert.ok(!content.includes('/guess-who'), 'Must NOT contain /guess-who');
    assert.ok(!/guess\s*who/i.test(content), 'Must NOT reference Guess Who');
  });

  await t.test('3. Grid layout responsiveness and branding', () => {
    assert.match(content, /grid-cols-1 md:grid-cols-2/, 'Must support responsive 1-column mobile and 2-column grid layout');
    assert.match(content, /ARENA X 2\.0/, 'Must maintain ARENA X 2.0 branding');
  });
});
