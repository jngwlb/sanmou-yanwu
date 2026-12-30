/// <reference types="vite/client" />

declare module 'virtual:game-database' {
  const database: unknown;
  export default database;
}

declare module 'virtual:catalog-version' {
  const version: string;
  export default version;
}

declare module 'virtual:lineup-model' {
  const model: {
    version: string;
    battles: number;
    popularity: { heroes: Record<string, number>; skills: Record<string, number> };
  };
  export default model;
}

declare module 'virtual:matchups' {
  type MatchupBuild = {
    formation: string;
    heroes: { name: string; skills: string[]; red: number; skillRed?: [number, number]; grade?: number }[];
  };
  const matchups: {
    date: string;
    completeMatches: number;
    observations: number;
    combinations: number;
    coveredObservations: number;
    matchups: { weight: number; sides: [MatchupBuild[], MatchupBuild[]] }[];
  };
  export default matchups;
}

declare module 'virtual:game-assets-manifest' {
  const manifest: unknown;
  export default manifest;
}

declare module 'virtual:common-teams' {
  const commonTeams: {
    date: string;
    teams: {
      players: number;
      builds: {
        formation: string;
        heroes: { name: string; skills: string[]; red: number; skillRed?: [number, number]; grade?: number }[];
      }[];
    }[];
  };
  export default commonTeams;
}
