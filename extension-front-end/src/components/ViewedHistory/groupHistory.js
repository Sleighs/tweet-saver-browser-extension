export function groupHistory(posts) {
  const nodes = new Map(posts.map(post => [post.statusId, { id: post.statusId, post, children: [] }]));
  const parentOf = new Map();
  for (const post of posts) {
    if (post.isReply === true && /^\d+$/.test(post.threadId || '') && post.threadId !== post.statusId) {
      parentOf.set(post.statusId, post.threadId);
    }
  }
  const resolved = new Set();
  for (const id of parentOf.keys()) {
    const path = [];
    const positions = new Map();
    let current = id;
    while (parentOf.has(current) && !resolved.has(current) && !positions.has(current)) {
      positions.set(current, path.length);
      path.push(current);
      current = parentOf.get(current);
    }
    if (positions.has(current)) {
      for (const cyclic of path.slice(positions.get(current))) parentOf.delete(cyclic);
    }
    for (const visited of path) resolved.add(visited);
  }
  for (const [id, parent] of parentOf) {
    if (!nodes.has(parent)) nodes.set(parent, { id: parent, post: null, children: [] });
    nodes.get(parent).children.push(nodes.get(id));
  }
  const roots = Array.from(nodes.values()).filter(node => !parentOf.has(node.id));
  const stack = roots.map(node => ({ node, visited: false }));
  while (stack.length) {
    const { node, visited } = stack.pop();
    if (!visited) {
      stack.push({ node, visited: true });
      for (const child of node.children) stack.push({ node: child, visited: false });
    } else {
      node.children.sort((a, b) => b.latest - a.latest);
      node.latest = node.children.reduce((latest, child) => Math.max(latest, child.latest), node.post?.timestamp || 0);
    }
  }
  roots.sort((a, b) => b.latest - a.latest);
  return roots;
}
