import { reddit } from '@devvit/web/server';

export const createPost = async () => {
  const day = new Date().toISOString().slice(0, 10);
  return await reddit.submitCustomPost({
    title: `Civic Grid ${day} — can your three projects save the city?`,
  });
};
