import test from 'node:test';
import assert from 'node:assert/strict';
import { groupHistory } from '../src/components/ViewedHistory/groupHistory.js';

const post = (statusId, timestamp, threadId) => ({ statusId, timestamp, threadId, isReply: !!threadId });

test('groups nested replies, missing parents, and sorts groups by latest view', () => {
  const groups = groupHistory([
    post('1', 10), post('2', 20, '1'), post('3', 40, '2'),
    post('4', 30), post('5', 50, '6')
  ]);
  assert.deepEqual(groups.map(group => group.id), ['6', '1', '4']);
  assert.equal(groups[0].post, null);
  assert.equal(groups[0].children[0].id, '5');
  assert.equal(groups[1].children[0].children[0].id, '3');
});

test('invalid, self-referential, and cyclic relations never lose history', () => {
  const groups = groupHistory([post('1', 1, '2'), post('2', 2, '1'), post('3', 3, '3'), post('4', 4, 'invalid')]);
  const ids = [];
  const visit = nodes => nodes.forEach(node => { if (node.post) ids.push(node.id); visit(node.children); });
  visit(groups);
  assert.deepEqual(ids.sort(), ['1', '2', '3', '4']);
});
