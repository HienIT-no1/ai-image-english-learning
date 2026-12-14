import { test } from 'node:test';
import assert from 'node:assert/strict';
import {allowedPath, historyMethodAllowed, paymentMethod, sameOrigin, isMutation} from '../src/lib/proxy-policy.mjs';

test('only known backend API paths can be proxied', () => {
  for (const path of ['vocabularies','topics/12/vocabularies','auth/session','learning/me/reviews','quizzes/7/answers','admin/vocabularies/4','games/word-shooter/1/rounds/2/finish']) assert.equal(allowedPath(path),true,path);
  for (const path of ['../.env','https://evil.test','database','admin/../../users','vocabularies/3/extra','auth/unknown','//evil.test','ai/weights']) assert.equal(allowedPath(path),false,path);
  for (const path of ['ai/history','ai/history/words','ai/history/42']) assert.equal(allowedPath(path),true,path);
  for (const path of ['ai/history/0','ai/history/01','ai/history/delete','ai/history/42/extra']) assert.equal(allowedPath(path),false,path);
  assert.equal(historyMethodAllowed('ai/history', 'GET'), true);
  assert.equal(historyMethodAllowed('ai/history', 'DELETE'), true);
  assert.equal(historyMethodAllowed('ai/history', 'POST'), false);
  assert.equal(historyMethodAllowed('ai/history/42', 'DELETE'), true);
  assert.equal(historyMethodAllowed('ai/history/words', 'GET'), true);
  assert.equal(historyMethodAllowed('ai/history/words', 'DELETE'), false);
});
test('mutations require an explicit matching origin', () => {
  assert.equal(sameOrigin('http://localhost:3000','http://localhost:3000/api/auth/login'),true);
  assert.equal(sameOrigin('https://evil.test','http://localhost:3000/api/auth/login'),false);
  assert.equal(sameOrigin(null,'http://localhost:3000'),false);
  assert.equal(sameOrigin('http://localhost:3001','http://localhost:3000'),false);
  assert.equal(isMutation('POST'),true); assert.equal(isMutation('GET'),false);
});
test('payment proxy permits only checkout creation, owned order reads and admin revenue reads', () => {
  const routes = {'payments/orders':'POST', [`payments/orders/${'ab'.repeat(16)}`]:'GET', 'admin/payments/revenue':'GET'};
  for (const [path, method] of Object.entries(routes)) {
    assert.equal(allowedPath(path), true);
    assert.equal(paymentMethod(path), method);
  }
  for (const path of ['payments/orders/latest', 'payments/vnpay/return', 'payments/vnpay/ipn', 'admin/payments/orders']) assert.equal(allowedPath(path), false);
});
