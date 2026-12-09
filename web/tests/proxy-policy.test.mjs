import { test } from 'node:test';
import assert from 'node:assert/strict';
import {allowedPath, sameOrigin, isMutation} from '../src/lib/proxy-policy.mjs';

test('only known backend API paths can be proxied', () => {
  for (const path of ['vocabularies','topics/12/vocabularies','auth/session','learning/me/reviews','quizzes/7/answers','admin/vocabularies/4','games/word-shooter/1/rounds/2/finish']) assert.equal(allowedPath(path),true,path);
  for (const path of ['../.env','https://evil.test','database','admin/../../users','vocabularies/3/extra','auth/unknown','//evil.test','ai/weights']) assert.equal(allowedPath(path),false,path);
});
test('mutations require an explicit matching origin', () => {
  assert.equal(sameOrigin('http://localhost:3000','http://localhost:3000/api/auth/login'),true);
  assert.equal(sameOrigin('https://evil.test','http://localhost:3000/api/auth/login'),false);
  assert.equal(sameOrigin(null,'http://localhost:3000'),false);
  assert.equal(sameOrigin('http://localhost:3001','http://localhost:3000'),false);
  assert.equal(isMutation('POST'),true); assert.equal(isMutation('GET'),false);
});
