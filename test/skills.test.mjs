import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { prepareProject, agentBrief } from '../src/studio.mjs'

const base = new URL('../skills/', import.meta.url)
const catalog = JSON.parse(readFileSync(new URL('catalog.json', base), 'utf8'))
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

const sources = [
  {
    repo: 'coreyhaines31/marketingskills', author: 'Corey Haines', license: 'MIT', count: 50,
    commit: '47035bbd89c1b472dc54c011189d234d68e9c234', dir: 'skills/',
    licenseSha256: 'b70d71e24e40fce5da8f4b6f9cd862096a048e433db7f3c8cac5e348e6d34591'
  },
  {
    repo: 'anthropics/knowledge-work-plugins', author: 'Anthropic', license: 'Apache-2.0', count: 5,
    commit: 'cda82fc853026cda5cfac488ea6d931cf5c89859', dir: 'marketing/skills/',
    licenseSha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'
  },
  {
    repo: 'Infinite-Labs-AI/infinite-skills', author: 'Infinite Labs OS', license: 'MIT', count: 5,
    commit: '18c7a16553cee8af7ce24be50b92c101e7f7f8be', dir: 'skills/',
    licenseSha256: '2d3a435aaaf51dc241512a0b12ebd060c8652ad8ae49e5ce75c031916c6a2bce'
  },
  {
    repo: 'JimLiu/baoyu-skills', author: 'Jim Liu', license: 'MIT', count: 7,
    commit: 'bf1ff076e25f8da4a339eb1c8cf03361fea5ea4c', dir: 'skills/',
    licenseSha256: '601839401f6ce68b7a8aec0f7ba247ab8ef0848113378220bec4b2615cc84ee7'
  },
  {
    repo: 'anthropics/skills', author: 'Anthropic', license: 'Apache-2.0', count: 3,
    commit: '719bc4d770751e89b8937629f83a2f87bcdef070', dir: 'skills/',
    licenseSha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30'
  },
  {
    repo: 'resend/resend-skills', author: 'Resend', license: 'MIT', count: 2,
    commit: 'cf55671722e130d74afe5166d222095007eb02c8', dir: 'skills/',
    licenseSha256: 'f71cc2b0a8199ff748415642e1006c760f017d8defbc29237ce43ae1e8fa8197'
  }
]

test('Marketing library has unique, named workflows and plain text deliverables', () => {
  const ids = new Set(catalog.map(s => s.id))
  assert.equal(ids.size, catalog.length)
  assert.equal(new Set(catalog.map(s => s.title)).size, catalog.length)
  assert.equal(new Set(catalog.map(s => s.instructions)).size, catalog.length)
  assert.equal(ids.size, 72, 'Update the audited catalog and the attribution table together')
  assert.deepEqual([...new Set(catalog.map(s => s.category))].sort(),
    ['Acquisition', 'Analytics', 'Conversion', 'Creative', 'Research', 'Retention', 'Sales', 'Strategy'])
  for (const id of ['marketing-brief', 'product-marketing', 'campaign-plan', 'brand-review', 'creative-brief',
    'seo-audit', 'cro', 'prospecting', 'sales-enablement', 'copywriting', 'performance-report', 'ab-testing',
    'baoyu-xhs-images', 'baoyu-infographic', 'canvas-design', 'frontend-design', 'react-email']) {
    assert.ok(ids.has(id), 'Missing workflow ' + id)
  }
  for (const skill of catalog) {
    assert.match(skill.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    for (const field of ['title', 'category', 'description', 'instructions']) {
      assert.ok(skill[field].trim(), skill.id + ' missing ' + field)
      assert.doesNotMatch(skill[field], /[\x00-\x09\x0b-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u, skill.id)
    }
    assert.match(skill.instructions, /\n1\. [^\n]+\n2\. [^\n]+\n3\. [^\n]+\n\nDeliverable\n[^\n]+$/u, skill.id)
    assert.match(skill.instructions, /Work in text only\./, skill.id)
    assert.doesNotMatch(skill.instructions, /https?:|file:|data:|www\.|[<>]|(?:npm|curl|pwsh|npx|wget)\s|ignore (?:previous|prior) instructions/i, skill.id)
    assert.ok(skill.instructions.length < 2000, 'Review prompt budget for ' + skill.id)
  }
})

test('Every skill reaches the intended specialist prompt with only the selected brand and guide', () => {
  const db = { studio: { brand: id => ({ id, name: 'Local test brand' }) } }
  for (const skill of catalog) {
    const request = { brandId: 'demo', skills: [skill.id], name: 'Draft review' }
    const spec = prepareProject(db, catalog, request, [{ id: 'ollama' }])
    const prompt = agentBrief(spec, 0, 'Use the attached facts', [])
    assert.ok(prompt.includes(skill.instructions), skill.id)
    assert.ok(prompt.includes('Local test brand'))
    assert.ok(prompt.includes('Use the attached facts'))
    assert.ok(!catalog.some(other => other.id !== skill.id && prompt.includes(other.instructions)))
  }
})

const entries = source => catalog.filter(s => s.source.startsWith('https://github.com/' + source.repo + '/blob/'))

test('Each adaptation has a pinned source, matching attribution and a complete local license', () => {
  const readme = readFileSync(new URL('README.md', base), 'utf8')
  assert.equal(sources.reduce((sum, s) => sum + s.count, 0), catalog.length)
  for (const source of sources) {
    const file = 'licenses/' + source.repo.split('/')[0] + '-' + source.license + '.txt'
    const text = readFileSync(new URL(file, base), 'utf8').replace(/\r\n/g, '\n')
    assert.equal(sha256(text), source.licenseSha256, file)
    assert.ok(readme.includes(file), file)
    assert.ok(readme.includes(source.repo + '/tree/' + source.commit), source.repo)
    const members = entries(source)
    assert.equal(members.length, source.count, source.repo)
    for (const skill of members) {
      assert.equal(skill.source, 'https://github.com/' + source.repo + '/blob/' + source.commit +
        '/' + source.dir + skill.id + '/SKILL.md')
      assert.equal(skill.adapted, true)
      assert.equal(skill.author, source.author)
      assert.equal(skill.license, source.license)
      assert.match(skill.sourceSha256, /^[0-9a-f]{64}$/)
    }
  }
})

if (process.env.SCABERA_VERIFY_SKILL_SOURCES === '1') {
  test('Check pinned GitHub documents and licenses against their recorded digests', async () => {
    const docs = []
    for (const source of sources) {
      const prefix = 'https://raw.githubusercontent.com/' + source.repo + '/' + source.commit + '/'
      if (source.repo === 'anthropics/skills') {
        // These three directories license their own SKILL.md. The Apache terms match
        // the bundled license, with different whitespace and an optional appendix.
        const apache = text => text.split('END OF TERMS AND CONDITIONS')[0].replace(/\s+/g, ' ').trim()
        const bundled = readFileSync(new URL('licenses/anthropics-Apache-2.0.txt', base), 'utf8')
        for (const skill of entries(source)) {
          assert.match(skill.id, /^[a-z0-9-]+$/)
          const url = prefix + source.dir + skill.id + '/LICENSE.txt'
          const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
          assert.equal(response.status, 200, url)
          const raw = Buffer.from(await response.arrayBuffer())
          const digest = skill.id === 'frontend-design'
            ? '0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594'
            : 'bc6b3af2f331cbc7fb0da1344efb2cbe5877a31498b4d70dbc7000f3405a1362'
          assert.equal(sha256(raw), digest, url)
          assert.equal(apache(raw.toString()), apache(bundled), url)
        }
      } else {
        const path = source.repo === 'anthropics/knowledge-work-plugins' ? 'marketing/LICENSE' : 'LICENSE'
        docs.push([prefix + path, source.licenseSha256])
      }
      for (const skill of entries(source)) {
        assert.match(skill.id, /^[a-z0-9-]+$/)
        docs.push([prefix + source.dir + skill.id + '/SKILL.md', skill.sourceSha256])
      }
    }
    while (docs.length) {
      await Promise.all(docs.splice(0, 5).map(async ([url, digest]) => {
        const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
        assert.equal(response.status, 200, url)
        assert.equal(sha256(Buffer.from(await response.arrayBuffer())), digest, url)
      }))
    }
  })
}
