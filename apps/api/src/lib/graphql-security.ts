import {
  GraphQLError,
  type ASTNode,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  type ValidationContext,
  type ValidationRule,
} from 'graphql';

const FIELD_WEIGHTS: Record<string, number> = {
  posts: 5,
  socialAccounts: 4,
  analyticsSummary: 8,
  auditLogs: 10,
  apiKeys: 5,
  aiApprovals: 6,
  metrics: 2,
};

export interface GraphQLSecurityLimits {
  maxDepth: number;
  maxComplexity: number;
  maxAliases: number;
  allowIntrospection: boolean;
}

export function getGraphQLLimits(): GraphQLSecurityLimits {
  return {
    maxDepth: Number(process.env.GRAPHQL_MAX_DEPTH || 5),
    maxComplexity: Number(process.env.GRAPHQL_MAX_COMPLEXITY || 150),
    maxAliases: 10,
    allowIntrospection:
      process.env.GRAPHQL_INTROSPECTION === 'true' || process.env.NODE_ENV !== 'production',
  };
}

export function createSecurityValidationRules(limits: GraphQLSecurityLimits): ValidationRule[] {
  return [
    (context: ValidationContext) => ({
      Field(node: FieldNode) {
        if (
          !limits.allowIntrospection &&
          (node.name.value === '__schema' || node.name.value === '__type')
        ) {
          context.reportError(
            new GraphQLError('GraphQL introspection is disabled in this environment', {
              nodes: [node],
              extensions: { code: 'GRAPHQL_INTROSPECTION_DISABLED' },
            })
          );
        }
      },
    }),

    (context: ValidationContext) => ({
      Document(doc: DocumentNode) {
        const fragments = new Map<string, FragmentDefinitionNode>();
        for (const def of doc.definitions) {
          if (def.kind === 'FragmentDefinition') {
            fragments.set(def.name.value, def);
          }
        }

        let aliasCount = 0;
        let maxObservedDepth = 0;
        let totalComplexity = 0;

        function measureNode(node: ASTNode, depth: number, visitedFragments: Set<string>): number {
          if (depth > maxObservedDepth) maxObservedDepth = depth;
          if (!('selectionSet' in node) || !node.selectionSet) return 0;

          let subtreeCost = 0;
          for (const sel of node.selectionSet.selections) {
            if (sel.kind === 'Field') {
              if (sel.alias) aliasCount += 1;
              const name = sel.name.value;
              const baseWeight = FIELD_WEIGHTS[name] ?? 1;

              let multiplier = 1;
              if (sel.arguments) {
                for (const arg of sel.arguments) {
                  if (arg.name.value === 'limit' && arg.value.kind === 'IntValue') {
                    const v = Number(arg.value.value);
                    if (Number.isFinite(v) && v > 0) multiplier = Math.min(v, 100);
                  }
                }
              }

              const childCost = measureNode(sel, depth + 1, visitedFragments);
              subtreeCost +=
                baseWeight + childCost * (multiplier > 1 ? Math.ceil(multiplier / 5) : 1);
            } else if (sel.kind === 'InlineFragment') {
              subtreeCost += measureNode(sel, depth, visitedFragments);
            } else if (sel.kind === 'FragmentSpread') {
              const fragName = sel.name.value;
              if (!visitedFragments.has(fragName)) {
                const frag = fragments.get(fragName);
                if (frag) {
                  const nextVisited = new Set(visitedFragments);
                  nextVisited.add(fragName);
                  subtreeCost += measureNode(frag, depth, nextVisited);
                }
              }
            }
          }
          return subtreeCost;
        }

        for (const def of doc.definitions) {
          if (def.kind === 'OperationDefinition') {
            totalComplexity += measureNode(def, 0, new Set());
          }
        }

        if (aliasCount > limits.maxAliases) {
          context.reportError(
            new GraphQLError(
              `Query alias count (${aliasCount}) exceeds maximum allowed (${limits.maxAliases})`,
              { extensions: { code: 'GRAPHQL_ALIAS_LIMIT_EXCEEDED' } }
            )
          );
        }

        if (maxObservedDepth > limits.maxDepth) {
          context.reportError(
            new GraphQLError(
              `Query depth (${maxObservedDepth}) exceeds maximum allowed (${limits.maxDepth})`,
              { extensions: { code: 'GRAPHQL_DEPTH_LIMIT_EXCEEDED' } }
            )
          );
        }

        if (totalComplexity > limits.maxComplexity) {
          context.reportError(
            new GraphQLError(
              `Query complexity (${totalComplexity}) exceeds maximum allowed (${limits.maxComplexity})`,
              { extensions: { code: 'GRAPHQL_COMPLEXITY_LIMIT_EXCEEDED' } }
            )
          );
        }
      },
    }),
  ];
}
