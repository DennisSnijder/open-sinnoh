/** The story's branches on seed 3: see story.ts. */
import { describeBranches, M5A_BRANCHES, M5B_BRANCHES, M5C_BRANCHES, M5C_ENDINGS } from './story.ts';

describeBranches([...M5A_BRANCHES, ...M5B_BRANCHES, ...M5C_BRANCHES, ...M5C_ENDINGS], [3]);
