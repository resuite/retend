import { eslintCompatPlugin } from '@oxlint/plugins';

function walkTree(root, visit) {
  const stack = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }

    if (Array.isArray(current)) {
      stack.push(...current);
      continue;
    }

    if (!(current instanceof Object)) {
      continue;
    }

    if (visit(current) === false) {
      return;
    }

    for (const [key, value] of Object.entries(current)) {
      if (key === 'parent') {
        continue;
      }

      if (value instanceof Object) {
        stack.push(value);
      }
    }
  }
}

function walkOwnBody(root, visit) {
  const stack = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }

    if (Array.isArray(current)) {
      stack.push(...current);
      continue;
    }

    if (!(current instanceof Object)) {
      continue;
    }

    if (current !== root) {
      if (current.type === 'ArrowFunctionExpression') {
        continue;
      }

      if (current.type === 'FunctionExpression') {
        continue;
      }

      if (current.type === 'FunctionDeclaration') {
        continue;
      }
    }

    if (visit(current) === false) {
      return;
    }

    for (const [key, value] of Object.entries(current)) {
      if (key === 'parent') {
        continue;
      }

      if (value instanceof Object) {
        stack.push(value);
      }
    }
  }
}

function isFunctionNode(node) {
  return (
    node?.type === 'FunctionDeclaration' ||
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression'
  );
}

function getTopLevelFunctions(program, componentsOnly = false) {
  const functions = [];

  for (const statement of program.body) {
    const node =
      statement.type === 'ExportDefaultDeclaration' ||
      statement.type === 'ExportNamedDeclaration'
        ? statement.declaration
        : statement;

    if (isFunctionNode(node)) {
      if (!componentsOnly || /^[A-Z]/u.test(node.id?.name ?? '')) {
        functions.push(node);
      }
      continue;
    }

    if (node?.type !== 'VariableDeclaration') {
      continue;
    }

    for (const declaration of node.declarations) {
      if (
        isFunctionNode(declaration.init) &&
        (!componentsOnly ||
          (declaration.id.type === 'Identifier' &&
            /^[A-Z]/u.test(declaration.id.name)))
      ) {
        functions.push(declaration.init);
      }
    }
  }

  return functions;
}

function getTopLevelJsxComponents(program) {
  return getTopLevelFunctions(program, true).filter((component) => {
    let containsJsx = false;
    walkOwnBody(component.body, (current) => {
      if (current.type === 'JSXElement' || current.type === 'JSXFragment') {
        containsJsx = true;
        return false;
      }
      return true;
    });
    return containsJsx;
  });
}

function getPropsDestructureStatement(component, propsName) {
  const firstStatement = component.body.body[0];
  if (!firstStatement) {
    return null;
  }

  if (firstStatement.type !== 'VariableDeclaration') {
    return null;
  }

  if (firstStatement.kind !== 'const') {
    return null;
  }

  const firstDeclaration = firstStatement.declarations[0];
  if (!firstDeclaration) {
    return null;
  }

  if (firstDeclaration.id.type !== 'ObjectPattern') {
    return null;
  }

  if (firstDeclaration.init?.type !== 'Identifier') {
    return null;
  }

  if (firstDeclaration.init.name !== propsName) {
    return null;
  }

  return firstStatement;
}

function isCellFactoryCall(node) {
  if (node.type !== 'CallExpression') {
    return false;
  }

  if (node.callee.type !== 'MemberExpression') {
    return false;
  }

  if (node.callee.computed) {
    return false;
  }

  if (node.callee.object.type !== 'Identifier') {
    return false;
  }

  if (node.callee.object.name !== 'Cell') {
    return false;
  }

  if (node.callee.property.type !== 'Identifier') {
    return false;
  }

  return (
    node.callee.property.name === 'source' ||
    node.callee.property.name === 'derived' ||
    node.callee.property.name === 'task'
  );
}

function getContainingFunction(node) {
  let parent = node.parent;

  while (parent) {
    if (
      parent.type === 'ArrowFunctionExpression' ||
      parent.type === 'FunctionExpression' ||
      parent.type === 'FunctionDeclaration'
    ) {
      return parent;
    }

    parent = parent.parent;
  }

  return null;
}

function isInsideFunction(node) {
  return getContainingFunction(node) !== null;
}

function isStaticStringLiteral(node) {
  if (node?.type !== 'Literal' && node?.type !== 'StringLiteral') {
    return false;
  }

  return typeof node.value === 'string';
}

function isNullLiteral(node) {
  return (
    (node?.type === 'Literal' || node?.type === 'NullLiteral') &&
    node.value === null
  );
}

function isRetendCellCall(node, propertyName) {
  if (node?.type !== 'CallExpression') {
    return false;
  }

  if (node.callee.type !== 'MemberExpression') {
    return false;
  }

  if (node.callee.computed) {
    return false;
  }

  if (node.callee.object.type !== 'Identifier') {
    return false;
  }

  if (node.callee.object.name !== 'Cell') {
    return false;
  }

  if (node.callee.property.type !== 'Identifier') {
    return false;
  }

  return node.callee.property.name === propertyName;
}

function isNamedCall(node, name) {
  return (
    node?.type === 'CallExpression' &&
    node.callee.type === 'Identifier' &&
    node.callee.name === name
  );
}

function unwrapExpression(node) {
  let current = node;

  while (
    current?.type === 'ParenthesizedExpression' ||
    current?.type === 'TSAsExpression' ||
    current?.type === 'TSTypeAssertion' ||
    current?.type === 'TSNonNullExpression'
  ) {
    current = current.expression;
  }

  return current;
}

function getStaticPropertyName(property) {
  if (property.type !== 'Property') {
    return null;
  }

  if (property.key.type === 'Identifier') {
    return property.key.name;
  }

  if (isStaticStringLiteral(property.key)) {
    return property.key.value;
  }

  return null;
}

function isTrueOnlyConditionObject(node) {
  if (node?.type !== 'ObjectExpression') {
    return false;
  }

  let hasTrueBranch = false;
  let hasFalseBranch = false;

  for (const property of node.properties) {
    const propertyName = getStaticPropertyName(property);
    if (propertyName === null) {
      return false;
    }

    if (propertyName === 'true') {
      hasTrueBranch = true;
    }

    if (propertyName === 'false') {
      hasFalseBranch = true;
    }
  }

  return hasTrueBranch && !hasFalseBranch;
}

function isProviderElementName(node) {
  if (node.type === 'JSXIdentifier') {
    return node.name === 'Provider';
  }

  if (node.type === 'JSXMemberExpression') {
    return isProviderElementName(node.property);
  }

  return false;
}

function getJsxAttribute(node, name) {
  for (const attribute of node.openingElement.attributes) {
    if (attribute.type !== 'JSXAttribute') {
      continue;
    }

    if (attribute.name.type !== 'JSXIdentifier') {
      continue;
    }

    if (attribute.name.name === name) {
      return attribute;
    }
  }

  return null;
}

function getStaticStringFromAttribute(attribute) {
  if (!attribute) {
    return null;
  }

  if (isStaticStringLiteral(attribute.value)) {
    return attribute.value.value;
  }

  if (attribute.value?.type !== 'JSXExpressionContainer') {
    return null;
  }

  const expression = unwrapExpression(attribute.value.expression);
  if (!isStaticStringLiteral(expression)) {
    return null;
  }

  return expression.value;
}

function isInternalHref(value) {
  return value.startsWith('/') && !value.startsWith('//');
}

function isResourceCreatingNode(node) {
  if (node.type === 'NewExpression') {
    if (node.callee.type !== 'Identifier') {
      return false;
    }

    return (
      node.callee.name === 'ResizeObserver' ||
      node.callee.name === 'MutationObserver' ||
      node.callee.name === 'IntersectionObserver'
    );
  }

  if (node.type !== 'CallExpression') {
    return false;
  }

  if (node.callee.type === 'Identifier') {
    return (
      node.callee.name === 'setInterval' ||
      node.callee.name === 'requestAnimationFrame'
    );
  }

  if (node.callee.type !== 'MemberExpression') {
    return false;
  }

  if (node.callee.computed) {
    return false;
  }

  if (node.callee.property.type !== 'Identifier') {
    return false;
  }

  return (
    node.callee.property.name === 'addEventListener' ||
    node.callee.property.name === 'observe' ||
    node.callee.property.name === 'subscribe'
  );
}

function effectCallbackCreatesResource(callback) {
  let createsResource = false;
  const root =
    callback.body.type === 'BlockStatement' ? callback.body : callback.body;

  walkOwnBody(root, (current) => {
    if (isResourceCreatingNode(current)) {
      createsResource = true;
      return false;
    }

    return true;
  });

  return createsResource;
}

function effectCallbackReturnsCleanup(callback) {
  if (callback.body.type !== 'BlockStatement') {
    const expression = unwrapExpression(callback.body);
    return (
      expression?.type === 'ArrowFunctionExpression' ||
      expression?.type === 'FunctionExpression'
    );
  }

  let hasCleanup = false;

  walkOwnBody(callback.body, (current) => {
    if (current.type !== 'ReturnStatement') {
      return true;
    }

    const expression = unwrapExpression(current.argument);
    if (!expression) {
      return true;
    }

    if (
      expression.type === 'ArrowFunctionExpression' ||
      expression.type === 'FunctionExpression' ||
      expression.type === 'Identifier'
    ) {
      hasCleanup = true;
      return false;
    }

    return true;
  });

  return hasCleanup;
}

function isSimpleHandlerExpression(expression) {
  const node = unwrapExpression(expression);

  if (!node) {
    return false;
  }

  if (
    node.type === 'CallExpression' ||
    node.type === 'AssignmentExpression' ||
    node.type === 'UpdateExpression' ||
    node.type === 'AwaitExpression'
  ) {
    return true;
  }

  if (node.type !== 'UnaryExpression') {
    return false;
  }

  return (
    node.operator === 'void' &&
    unwrapExpression(node.argument)?.type === 'CallExpression'
  );
}

function isSimpleInlineHandler(callback) {
  if (callback.body.type !== 'BlockStatement') {
    return isSimpleHandlerExpression(callback.body);
  }

  if (callback.body.body.length !== 1) {
    return false;
  }

  const statement = callback.body.body[0];
  return (
    statement.type === 'ExpressionStatement' &&
    isSimpleHandlerExpression(statement.expression)
  );
}

function containsAwaitExpression(root) {
  let found = false;

  walkOwnBody(root, (current) => {
    if (current.type === 'AwaitExpression') {
      found = true;
      return false;
    }

    return true;
  });

  return found;
}

function isCellSetCallWithReset(node, cellNames) {
  if (node.type !== 'CallExpression') {
    return false;
  }

  if (node.callee.type !== 'MemberExpression') {
    return false;
  }

  if (node.callee.computed) {
    return false;
  }

  if (node.callee.object.type !== 'Identifier') {
    return false;
  }

  if (!cellNames.has(node.callee.object.name)) {
    return false;
  }

  if (node.callee.property.type !== 'Identifier') {
    return false;
  }

  if (node.callee.property.name !== 'set') {
    return false;
  }

  const value = unwrapExpression(node.arguments[0]);
  return (
    isNullLiteral(value) || (value?.type === 'Literal' && value.value === false)
  );
}

function containsCellSetReset(root, cellNames) {
  let found = false;

  walkOwnBody(root, (current) => {
    if (isCellSetCallWithReset(current, cellNames)) {
      found = true;
      return false;
    }

    return true;
  });

  return found;
}

function getComponentSourceCellNames(component) {
  const cellNames = new Set();

  if (component.body.type !== 'BlockStatement') {
    return cellNames;
  }

  for (const statement of component.body.body) {
    if (statement.type !== 'VariableDeclaration') {
      continue;
    }

    for (const declaration of statement.declarations) {
      if (declaration.id.type !== 'Identifier') {
        continue;
      }

      if (!isRetendCellCall(declaration.init, 'source')) {
        continue;
      }

      const initialValue = unwrapExpression(declaration.init.arguments[0]);
      if (!isNullLiteral(initialValue) && initialValue?.value !== false) {
        continue;
      }

      cellNames.add(declaration.id.name);
    }
  }

  return cellNames;
}

const asyncBooleanStateNamePattern =
  /(?:^|_)(?:busy|loading|pending|saving|sending|submitting|uploading|working|processing|refreshing|retrying|deleting|creating|updating|fetching|requesting|inflight|in_flight)(?:$|_)/iu;
const asyncErrorStateNamePattern = /(?:^|_)(?:error|failure)(?:$|_)/iu;
const activeAsyncValuePattern =
  /^(?:busy|creating|deleting|fetching|loading|pending|processing|refreshing|requesting|retrying|saving|sending|submitting|updating|uploading|working)$/u;
const settledAsyncValuePattern =
  /^(?:complete|completed|done|error|failed|failure|idle|ready|saved|sent|success)$/u;

function getStaticLiteralValue(node) {
  const value = unwrapExpression(node);
  if (isNullLiteral(value)) {
    return null;
  }
  if (value?.type === 'Literal' || value?.type === 'StringLiteral') {
    return value.value;
  }
  return undefined;
}

function collectAsyncEvents(root, sourceNames) {
  const events = [];

  function visit(current, allowFunction = false) {
    if (!current) {
      return;
    }
    if (Array.isArray(current)) {
      for (const item of current) visit(item, allowFunction);
      return;
    }
    if (!(current instanceof Object)) {
      return;
    }
    if (!allowFunction && isFunctionNode(current)) {
      return;
    }
    if (current.type === 'AwaitExpression') {
      visit(current.argument);
      events.push({ type: 'await' });
      return;
    }
    if (isRetendCellCall(current, 'batch')) {
      for (const argument of current.arguments) {
        visit(isFunctionNode(argument) ? argument.body : argument, true);
      }
      return;
    }
    if (
      current.type === 'CallExpression' &&
      current.callee.type === 'MemberExpression' &&
      !current.callee.computed &&
      current.callee.object.type === 'Identifier' &&
      sourceNames.has(current.callee.object.name) &&
      current.callee.property.type === 'Identifier' &&
      current.callee.property.name === 'set'
    ) {
      events.push({
        type: 'set',
        cell: current.callee.object.name,
        value: getStaticLiteralValue(current.arguments[0]),
      });
      return;
    }
    for (const [key, value] of Object.entries(current)) {
      if (key !== 'parent' && key !== 'type') visit(value);
    }
  }

  visit(root, true);
  return events;
}

function hasAsyncTransition(events, cell, starts, ends) {
  let started = false;
  let awaited = false;

  for (const event of events) {
    if (event.type === 'await') {
      awaited ||= started;
      continue;
    }
    if (event.cell !== cell) {
      continue;
    }
    if (starts(event.value)) {
      started = true;
      continue;
    }
    if (started && awaited && ends(event.value)) {
      return true;
    }
  }
  return false;
}

function isManualAsyncCell(name, initialValue, events) {
  const normalizedName = name
    .replace(/([a-z0-9])([A-Z])/gu, '$1_$2')
    .toLowerCase();
  const isActive = (value) =>
    value === true || activeAsyncValuePattern.test(value);
  const isSettled = (value) =>
    value === false || settledAsyncValuePattern.test(value);
  const isReset = (value) => value === null || value === '';

  if (
    typeof initialValue === 'boolean' &&
    asyncBooleanStateNamePattern.test(normalizedName)
  ) {
    return hasAsyncTransition(events, name, isActive, isSettled);
  }
  if (
    typeof initialValue === 'string' &&
    (activeAsyncValuePattern.test(initialValue) ||
      settledAsyncValuePattern.test(initialValue))
  ) {
    return hasAsyncTransition(events, name, isActive, isSettled);
  }
  if (
    asyncErrorStateNamePattern.test(normalizedName) &&
    isReset(initialValue)
  ) {
    return hasAsyncTransition(
      events,
      name,
      isReset,
      (value) => !isReset(value)
    );
  }
  return false;
}

function containsCallToName(root, name) {
  const expression = unwrapExpression(root);
  if (expression?.type === 'Identifier' && expression.name === name) {
    return true;
  }

  let found = false;
  walkTree(root, (current) => {
    if (
      current.type === 'CallExpression' &&
      current.callee.type === 'Identifier' &&
      current.callee.name === name
    ) {
      found = true;
      return false;
    }
    return true;
  });
  return found;
}

const validEventModifiers = new Set([
  'once',
  'passive',
  'prevent',
  'self',
  'stop',
]);

const mutatingCellValueMethods = new Set([
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
]);

function getJsxAttributeName(node) {
  if (node.name.type !== 'JSXIdentifier') {
    return null;
  }

  return node.name.name;
}

function getRetendEventAttributeParts(attributeName) {
  if (!/^on[A-Z]/u.test(attributeName)) {
    return null;
  }

  const [eventName, ...modifiers] = attributeName.split('--');
  return { eventName, modifiers };
}

function isCellGetCall(node) {
  if (node?.type !== 'CallExpression') {
    return false;
  }

  if (node.arguments.length > 0) {
    return false;
  }

  if (node.callee.type !== 'MemberExpression') {
    return false;
  }

  if (node.callee.computed) {
    return false;
  }

  if (node.callee.property.type !== 'Identifier') {
    return false;
  }

  return node.callee.property.name === 'get';
}

/**
 * Whether an assignment or mutation target is reached through the value of a
 * cell's `.get()`: `items.get()[0]`, `items.get().list.push(...)`. Keys and
 * arguments along the way are not part of the target, so `obj[key.get()]`
 * is not.
 */
function isReachedThroughCellGet(node) {
  let current = unwrapExpression(node);

  while (current) {
    if (isCellGetCall(current)) {
      return true;
    }

    if (current.type === 'MemberExpression') {
      current = unwrapExpression(current.object);
      continue;
    }

    // A method's result, such as items.get().filter(...), can hold the
    // cell's own objects.
    if (
      current.type === 'CallExpression' &&
      current.callee.type === 'MemberExpression'
    ) {
      current = unwrapExpression(current.callee.object);
      continue;
    }

    return false;
  }

  return false;
}

const requireSubmitPrevent = {
  meta: {
    docs: {
      description: 'require prevent on submit handlers',
    },
    schema: [],
    messages: {
      unexpected: 'Use the prevent event modifier on submit handlers.',
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        if (node.openingElement.name.type !== 'JSXIdentifier') {
          return;
        }

        if (node.openingElement.name.name !== ['f', 'o', 'r', 'm'].join('')) {
          return;
        }

        for (const attribute of node.openingElement.attributes) {
          if (attribute.type !== 'JSXAttribute') {
            continue;
          }

          const attributeName = getJsxAttributeName(attribute);
          if (!attributeName) {
            continue;
          }

          const eventParts = getRetendEventAttributeParts(attributeName);
          if (eventParts?.eventName !== `on${'Submit'}`) {
            continue;
          }

          if (eventParts.modifiers.includes('prevent')) {
            continue;
          }
          context.report({ node: attribute.name, messageId: 'unexpected' });
          return;
        }
      },
    };
  },
};

const invalidEventModifiers = {
  meta: {
    docs: {
      description: 'disallow unknown Retend event modifiers',
    },
    schema: [],
    messages: {
      invalid: 'Unknown Retend event modifier.',
      passivePrevent: '`--passive` cannot be combined with `--prevent`.',
    },
  },
  createOnce(context) {
    return {
      JSXAttribute(node) {
        const attributeName = getJsxAttributeName(node);
        if (!attributeName) {
          return;
        }

        const eventParts = getRetendEventAttributeParts(attributeName);
        if (!eventParts || eventParts.modifiers.length === 0) {
          return;
        }

        for (const modifier of eventParts.modifiers) {
          if (validEventModifiers.has(modifier)) {
            continue;
          }
          context.report({ node: node.name, messageId: 'invalid' });
          return;
        }

        if (
          eventParts.modifiers.includes('passive') &&
          eventParts.modifiers.includes('prevent')
        ) {
          context.report({ node: node.name, messageId: 'passivePrevent' });
        }
      },
    };
  },
};

const noCellMutationWithoutSet = {
  meta: {
    docs: {
      description: 'disallow direct mutation of Cell .get() values',
    },
    schema: [],
    messages: {
      unexpected:
        'Do not mutate the value returned by `.get()`. Update the Cell with a new value instead.',
    },
  },
  createOnce(context) {
    return {
      AssignmentExpression(node) {
        if (!isReachedThroughCellGet(node.left)) {
          return;
        }
        context.report({ node: node.left, messageId: 'unexpected' });
      },
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') {
          return;
        }

        if (node.callee.computed) {
          return;
        }

        if (node.callee.property.type !== 'Identifier') {
          return;
        }

        if (!mutatingCellValueMethods.has(node.callee.property.name)) {
          return;
        }

        if (!isReachedThroughCellGet(node.callee.object)) {
          return;
        }
        context.report({ node: node.callee.property, messageId: 'unexpected' });
      },
      UnaryExpression(node) {
        if (node.operator !== 'delete') {
          return;
        }

        if (!isReachedThroughCellGet(node.argument)) {
          return;
        }
        context.report({ node, messageId: 'unexpected' });
      },
      UpdateExpression(node) {
        if (!isReachedThroughCellGet(node.argument)) {
          return;
        }
        context.report({ node, messageId: 'unexpected' });
      },
    };
  },
};

const noAsyncComponent = {
  meta: {
    docs: {
      description: 'disallow async Retend JSX components',
    },
    schema: [],
    messages: {
      unexpected:
        'Retend components should not be `async`. Put async work in cells, tasks, or lifecycle hooks.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const component of getTopLevelJsxComponents(node)) {
          if (!component.async) {
            continue;
          }
          context.report({ node: component, messageId: 'unexpected' });
        }
      },
    };
  },
};

const noModuleCell = {
  meta: {
    docs: {
      description:
        'disallow Cell.source(), Cell.derived(), and Cell.task() at module scope',
    },
    schema: [],
    messages: {
      unexpected:
        'Cells should ideally be declared in the render path. To share access to a cell across multiple distant components, consider a wrapper provider and the scopes API.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!isCellFactoryCall(node)) {
          return;
        }

        if (isInsideFunction(node)) {
          return;
        }

        context.report({ node: node.callee.property, messageId: 'unexpected' });
      },
    };
  },
};

const taskDefineAtComponentLevel = {
  meta: {
    docs: {
      description: 'require Cell.task() declarations at component level',
    },
    schema: [],
    messages: {
      unexpected:
        'Define Cell.task() in the component body, then call .runWith() inside handlers.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const component of getTopLevelJsxComponents(node)) {
          walkTree(component.body, (current) => {
            if (!isCellFactoryCall(current)) {
              return true;
            }

            if (current.callee.property.name !== 'task') {
              return true;
            }

            if (getContainingFunction(current) === component) {
              return true;
            }

            context.report({
              node: current.callee.property,
              messageId: 'unexpected',
            });
            return false;
          });
        }
      },
    };
  },
};

const preferCellTask = {
  meta: {
    docs: {
      description: 'prefer Cell.task() for async UI actions',
    },
    schema: [],
    messages: {
      unexpected:
        'Use Cell.task() for async UI actions instead of try/catch/finally with manual loading state. Read task.pending and task.error for UI state.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const component of getTopLevelJsxComponents(node)) {
          const sourceCellNames = getComponentSourceCellNames(component);
          if (sourceCellNames.size === 0) {
            continue;
          }

          walkTree(component.body, (current) => {
            if (current.type !== 'TryStatement') {
              return true;
            }

            if (!current.handler || !current.finalizer) {
              return true;
            }

            if (!containsAwaitExpression(current.block)) {
              return true;
            }

            if (!containsCellSetReset(current.finalizer, sourceCellNames)) {
              return true;
            }

            context.report({ node: current, messageId: 'unexpected' });
            return false;
          });
        }
      },
    };
  },
};

const noManualAsyncState = {
  meta: {
    docs: {
      description:
        'disallow Cell.source() values that manually mirror async lifecycle state',
    },
    schema: [],
    messages: {
      task: '`{{operation}}` manually mirrors async lifecycle state in {{cells}}. Define this explicitly triggered operation with `Cell.task()` and read `.pending` / `.error` instead. Keep `Cell.source()` only for independent UI or synchronous validation state.',
      derivedAsync:
        '`{{operation}}` manually mirrors automatically loaded async state in {{cells}}. Use `Cell.derivedAsync()` and read `.pending` / `.error`; call `.revalidate()` for explicit retries.',
      generic:
        "`{{operation}}` manually mirrors async lifecycle state in {{cells}}. Use `Cell.task()` for explicitly triggered work or `Cell.derivedAsync()` for automatically evaluated/reactive work, and read the primitive's `.pending` / `.error` state.",
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const scope of getTopLevelFunctions(node)) {
          if (scope.body.type !== 'BlockStatement') {
            continue;
          }

          const sourceCells = new Map();
          const operations = [];

          for (const statement of scope.body.body) {
            if (
              statement.type === 'FunctionDeclaration' &&
              statement.async &&
              statement.id?.name
            ) {
              operations.push({
                name: statement.id.name,
                node: statement,
                body: statement.body,
              });
              continue;
            }

            if (statement.type !== 'VariableDeclaration') {
              continue;
            }

            for (const declaration of statement.declarations) {
              if (declaration.id.type !== 'Identifier') {
                continue;
              }
              if (isRetendCellCall(declaration.init, 'source')) {
                sourceCells.set(
                  declaration.id.name,
                  getStaticLiteralValue(declaration.init.arguments[0])
                );
              }
              if (isFunctionNode(declaration.init) && declaration.init.async) {
                operations.push({
                  name: declaration.id.name,
                  node: declaration.init,
                  body: declaration.init.body,
                });
              }
            }
          }

          for (const operation of operations) {
            const events = collectAsyncEvents(operation.body, sourceCells);
            if (!events.some((event) => event.type === 'await')) {
              continue;
            }

            const manualStateCells = [...sourceCells]
              .filter(([name, initialValue]) =>
                isManualAsyncCell(name, initialValue, events)
              )
              .map(([name]) => name);
            if (manualStateCells.length === 0) {
              continue;
            }

            let automaticallyTriggered = false;
            let eventHandler = false;
            walkTree(scope.body, (current) => {
              if (
                (isNamedCall(current, 'onSetup') ||
                  isNamedCall(current, 'onConnected')) &&
                current.arguments.some((argument) =>
                  containsCallToName(argument, operation.name)
                )
              ) {
                automaticallyTriggered = true;
              }

              if (
                current.type === 'JSXAttribute' &&
                /^on[A-Z]/u.test(getJsxAttributeName(current) ?? '') &&
                current.value?.type === 'JSXExpressionContainer' &&
                containsCallToName(current.value.expression, operation.name)
              ) {
                eventHandler = true;
              }

              return !(automaticallyTriggered && eventHandler);
            });

            context.report({
              node: operation.node,
              messageId: automaticallyTriggered
                ? 'derivedAsync'
                : eventHandler
                  ? 'task'
                  : 'generic',
              data: {
                operation: operation.name,
                cells: manualStateCells.map((name) => `\`${name}\``).join(', '),
              },
            });
          }
        }
      },
    };
  },
};

const noModuleJsx = {
  meta: {
    docs: {
      description: 'disallow JSX at module level',
    },
    schema: [],
    messages: {
      unexpected: 'JSX must be declared within functions.',
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        let parent = node.parent;
        while (parent) {
          if (
            parent.type === 'ArrowFunctionExpression' ||
            parent.type === 'FunctionExpression' ||
            parent.type === 'FunctionDeclaration'
          ) {
            return;
          }
          parent = parent.parent;
        }
        context.report({ node, messageId: 'unexpected' });
      },
      JSXFragment(node) {
        let parent = node.parent;
        while (parent) {
          if (
            parent.type === 'ArrowFunctionExpression' ||
            parent.type === 'FunctionExpression' ||
            parent.type === 'FunctionDeclaration'
          ) {
            return;
          }
          parent = parent.parent;
        }
        context.report({ node, messageId: 'unexpected' });
      },
    };
  },
};

/**
 * Whether a parameter, or a parameter's default, belongs to a function that
 * no-inline-object-type checks the parameters of.
 */
function isCheckedParam(node) {
  const param = node.parent?.type === 'AssignmentPattern' ? node.parent : node;
  return isFunctionNode(param.parent) && param.parent.params.includes(param);
}

const noInlineObjectType = {
  meta: {
    docs: {
      description: 'disallow inline object types',
    },
    schema: [],
    messages: {
      unexpected:
        'Use an interface or type statement instead of inline object type.',
    },
  },
  createOnce(context) {
    const checkParam = (param) => {
      if (!param) {
        return;
      }

      if (
        param.type === 'Identifier' &&
        param.typeAnnotation?.type === 'TSTypeAnnotation' &&
        param.typeAnnotation.typeAnnotation?.type === 'TSTypeLiteral'
      ) {
        context.report({
          node: param.typeAnnotation.typeAnnotation,
          messageId: 'unexpected',
        });
        return;
      }

      if (param.type === 'AssignmentPattern') {
        checkParam(param.left);
      }
    };

    return {
      FunctionDeclaration(node) {
        for (const param of node.params) {
          checkParam(param);
        }
      },
      ArrowFunctionExpression(node) {
        for (const param of node.params) {
          checkParam(param);
        }
      },
      FunctionExpression(node) {
        for (const param of node.params) {
          checkParam(param);
        }
      },
      TSTypeLiteral(node) {
        let parent = node.parent;
        while (parent) {
          if (parent.type === 'TSTypeAliasDeclaration') {
            return;
          }

          parent = parent.parent;
        }

        // Parameters of functions with a body are reported by checkParam.
        // Other annotated names, such as variables and the parameters of
        // declared functions, are reported here.
        if (node.parent?.type === 'TSTypeAnnotation') {
          const owner = node.parent.parent;
          if (
            (owner?.type === 'Identifier' ||
              owner?.type === 'AssignmentPattern') &&
            isCheckedParam(owner)
          ) {
            return;
          }
        }

        context.report({ node, messageId: 'unexpected' });
      },
    };
  },
};

const noClassName = {
  meta: {
    docs: {
      description: 'disallow className in Retend JSX',
    },
    schema: [],
    messages: {
      unexpected:
        'Use the `class` prop instead of `className`. Retend uses standard HTML attributes.',
    },
  },
  createOnce(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier') {
          return;
        }

        if (node.name.name !== 'className') {
          return;
        }

        context.report({ node: node.name, messageId: 'unexpected' });
      },
    };
  },
};

const propsDestructureFirst = {
  meta: {
    docs: {
      description: 'require destructuring props as the first statement',
    },
    schema: [],
    messages: {
      destructure:
        'Destructure props as the first statement in the component. Use `const { x } = props` instead of `props.x`.',
      member:
        'Use destructured props (`const { x } = props`) instead of `props.x`.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const component of getTopLevelJsxComponents(node)) {
          const propsParam = component.params[0];
          if (!propsParam) {
            continue;
          }

          if (propsParam.type === 'ObjectPattern') {
            context.report({ node: propsParam, messageId: 'destructure' });
            continue;
          }

          if (propsParam.type !== 'Identifier') {
            continue;
          }

          if (component.body.type !== 'BlockStatement') {
            context.report({ node: component.body, messageId: 'destructure' });
            continue;
          }

          const propsName = propsParam.name;
          const propsStatement = getPropsDestructureStatement(
            component,
            propsName
          );

          if (!propsStatement) {
            let reported = false;
            for (const statement of component.body.body) {
              walkOwnBody(statement, (current) => {
                if (current.type !== 'Identifier') {
                  return true;
                }

                if (current.name !== propsName) {
                  return true;
                }

                if (current.parent?.type === 'JSXSpreadAttribute') {
                  return true;
                }

                context.report({ node: current, messageId: 'destructure' });
                reported = true;
                return false;
              });

              if (reported) {
                break;
              }
            }

            continue;
          }

          for (const statement of component.body.body.slice(1)) {
            let reported = false;
            walkOwnBody(statement, (current) => {
              if (
                current.type === 'MemberExpression' &&
                current.object.type === 'Identifier' &&
                current.object.name === propsName
              ) {
                context.report({ node: current, messageId: 'member' });
                reported = true;
                return false;
              }

              if (
                current.type === 'JSXMemberExpression' &&
                current.object.type === 'JSXIdentifier' &&
                current.object.name === propsName
              ) {
                context.report({ node: current, messageId: 'member' });
                reported = true;
                return false;
              }

              return true;
            });

            // One report per component; the next component is still checked.
            if (reported) {
              break;
            }
          }
        }
      },
    };
  },
};

const noTemplatedClass = {
  meta: {
    docs: {
      description: 'disallow templated class values in Retend JSX',
    },
    schema: [],
    messages: {
      unexpected:
        'Use array or object syntax for dynamic class values in Retend JSX.',
    },
  },
  createOnce(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier') {
          return;
        }

        if (node.name.name !== 'class') {
          return;
        }

        if (node.value?.type !== 'JSXExpressionContainer') {
          return;
        }

        let reported = false;
        walkOwnBody(node.value.expression, (current) => {
          if (
            current.type === 'TemplateLiteral' &&
            current.expressions.length > 0
          ) {
            context.report({ node: current, messageId: 'unexpected' });
            reported = true;
            return false;
          }

          if (current.type === 'BinaryExpression' && current.operator === '+') {
            context.report({ node: current, messageId: 'unexpected' });
            reported = true;
            return false;
          }

          if (
            current.type === 'CallExpression' &&
            current.callee.type === 'MemberExpression' &&
            !current.callee.computed &&
            current.callee.property.type === 'Identifier' &&
            current.callee.property.name === 'join'
          ) {
            context.report({
              node: current.callee.property,
              messageId: 'unexpected',
            });
            reported = true;
            return false;
          }

          return true;
        });

        if (reported) {
          return;
        }
      },
    };
  },
};

function getStaticJsxStringValue(attribute) {
  if (
    attribute.value?.type === 'Literal' ||
    attribute.value?.type === 'StringLiteral'
  ) {
    return typeof attribute.value.value === 'string'
      ? attribute.value.value
      : null;
  }

  if (attribute.value?.type !== 'JSXExpressionContainer') {
    return null;
  }

  if (
    attribute.value.expression.type !== 'Literal' &&
    attribute.value.expression.type !== 'StringLiteral'
  ) {
    return null;
  }

  return typeof attribute.value.expression.value === 'string'
    ? attribute.value.expression.value
    : null;
}

function isValidTeleportSelector(selector) {
  return (
    /^#[A-Za-z][\w-]*$/u.test(selector) || /^[A-Za-z][\w-]*$/u.test(selector)
  );
}

const validTeleportSelector = {
  meta: {
    docs: {
      description: 'enforce selectors supported by Teleport',
    },
    schema: [],
    messages: {
      unexpected: 'Teleport only supports tag names and #id selectors.',
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        const openingElement = node.openingElement;
        if (openingElement.name.type !== 'JSXIdentifier') {
          return;
        }

        if (openingElement.name.name !== 'Teleport') {
          return;
        }

        for (const attribute of openingElement.attributes) {
          if (attribute.type !== 'JSXAttribute') {
            continue;
          }

          if (attribute.name.type !== 'JSXIdentifier') {
            continue;
          }

          if (attribute.name.name !== 'to') {
            continue;
          }

          const selector = getStaticJsxStringValue(attribute);
          if (selector === null) {
            return;
          }

          if (isValidTeleportSelector(selector)) {
            return;
          }

          context.report({ node: attribute, messageId: 'unexpected' });
          return;
        }
      },
    };
  },
};

const noGetInJsx = {
  meta: {
    docs: {
      description: 'disallow .get() in JSX expressions',
    },
    schema: [],
    messages: {
      unexpected:
        'Calling .get() in JSX returns a static snapshot. Pass the Cell directly.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') {
          return;
        }

        if (node.callee.computed) {
          return;
        }

        if (node.callee.property.type !== 'Identifier') {
          return;
        }

        if (node.callee.property.name !== 'get') {
          return;
        }

        // A cell's get() takes no argument; Map, URLSearchParams and
        // Headers take one.
        if (node.arguments.length > 0) {
          return;
        }

        let parent = node.parent;
        while (parent) {
          if (
            parent.type === 'CallExpression' &&
            parent.callee.type === 'MemberExpression' &&
            !parent.callee.computed &&
            parent.callee.object.type === 'Identifier' &&
            parent.callee.object.name === 'Cell' &&
            parent.callee.property.type === 'Identifier'
          ) {
            if (parent.callee.property.name === 'derived') {
              return;
            }

            if (parent.callee.property.name === 'derivedAsync') {
              return;
            }
          }

          // `.get()` inside a deferred closure (event handler, nested
          // callback) runs after render, so it is not a static snapshot.
          // Only render callbacks passed directly to For/If/Switch still
          // execute during render and must keep reporting.
          if (
            parent.type === 'ArrowFunctionExpression' ||
            parent.type === 'FunctionExpression' ||
            parent.type === 'FunctionDeclaration'
          ) {
            if (!isRenderCallback(parent)) {
              return;
            }
          }

          if (parent.type === 'JSXExpressionContainer') {
            context.report({
              node: node.callee.property,
              messageId: 'unexpected',
            });
            return;
          }

          parent = parent.parent;
        }
      },
    };
  },
};

/**
 * Whether a call is one of Retend's control flow helpers, whose callbacks
 * run while rendering: For, If, Switch or Switch.OnProperty.
 */
function isControlFlowCall(node) {
  if (node?.type !== 'CallExpression') {
    return false;
  }

  const { callee } = node;
  if (callee.type === 'Identifier') {
    return ['For', 'If', 'Switch'].includes(callee.name);
  }

  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.property.type !== 'Identifier'
  ) {
    return false;
  }

  if (['For', 'If', 'Switch'].includes(callee.property.name)) {
    return true;
  }

  return (
    callee.property.name === 'OnProperty' &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'Switch'
  );
}

/**
 * Whether a function is a render callback: passed straight to a control flow
 * helper, or given in the object of cases or branches passed to one
 * (`If(c, { true, false })`, `Switch(v, { a, b })`).
 */
function isRenderCallback(fn) {
  const parent = fn.parent;
  if (isControlFlowCall(parent) && parent.arguments.includes(fn)) {
    return true;
  }

  if (parent?.type !== 'Property' || parent.value !== fn) {
    return false;
  }

  const object = parent.parent;
  return (
    object?.type === 'ObjectExpression' &&
    isControlFlowCall(object.parent) &&
    object.parent.arguments.includes(object)
  );
}

const noDerivedInJsx = {
  meta: {
    docs: {
      description: 'disallow Cell.derived() in JSX expressions',
    },
    schema: [],
    messages: {
      unexpected:
        'Hoist `Cell.derived()` out of JSX into a variable in the parent scope.',
    },
  },
  createOnce(context) {
    const reported = new WeakSet();

    const reportInlineDerived = (root) => {
      const stack = [root];

      while (stack.length > 0) {
        const current = stack.pop();
        if (!current) {
          continue;
        }

        if (Array.isArray(current)) {
          stack.push(...current);
          continue;
        }

        if (!(current instanceof Object)) {
          continue;
        }

        if (
          current.type === 'CallExpression' &&
          current.callee.type === 'MemberExpression' &&
          !current.callee.computed &&
          current.callee.object.type === 'Identifier' &&
          current.callee.object.name === 'Cell' &&
          current.callee.property.type === 'Identifier' &&
          current.callee.property.name === 'derived'
        ) {
          if (!reported.has(current)) {
            reported.add(current);
            context.report({
              node: current.callee.property,
              messageId: 'unexpected',
            });
          }
        }

        for (const [key, value] of Object.entries(current)) {
          if (key === 'parent') {
            continue;
          }

          if (value instanceof Object) {
            stack.push(value);
          }
        }
      }
    };

    /** Top-level PascalCase functions of the file being linted. */
    let components = new Set();

    return {
      Program(node) {
        components = new Set(getTopLevelFunctions(node, true));
      },
      JSXExpressionContainer(node) {
        reportInlineDerived(node.expression);
      },
      // What a component returns is rendered, like a JSX expression. A hook
      // or helper returning a derived cell is how they are meant to work.
      ReturnStatement(node) {
        if (!components.has(getContainingFunction(node))) {
          return;
        }
        reportInlineDerived(node.argument);
      },
    };
  },
};

const noIfThreeArgs = {
  meta: {
    docs: {
      description: 'disallow legacy or noisy If() branch syntax',
    },
    schema: [],
    messages: {
      threeArgs:
        'Do not pass a third argument to `If()`. Use `If(value, trueFn)` for a true-only branch, `If(value, { false: falseFn })` for a false-only branch, or `If(value, { true: trueFn, false: falseFn })` when both branches are present.',
      trueOnlyObject:
        'Do not use an object bag for a true-only `If()` branch. Pass the render function directly as the second argument: `If(value, trueFn)`.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!isNamedCall(node, 'If')) {
          return;
        }

        if (node.arguments.length >= 3) {
          context.report({ node: node.arguments[2], messageId: 'threeArgs' });
          return;
        }

        const branchArgument = unwrapExpression(node.arguments[1]);
        if (!isTrueOnlyConditionObject(branchArgument)) {
          return;
        }

        context.report({ node: branchArgument, messageId: 'trueOnlyObject' });
      },
    };
  },
};

const noJsxControlFlow = {
  meta: {
    docs: {
      description:
        'disallow ternaries and logical operators in JSX expressions',
    },
    schema: [],
    messages: {
      conditional:
        "Use `If` or `Switch` from 'retend' instead of ternary expressions in JSX.",
      logical:
        "Use `If` from 'retend' instead of logical operators (`&&`, `||`) in JSX.",
    },
  },
  createOnce(context) {
    return {
      JSXExpressionContainer(node) {
        if (node.expression.type === 'ConditionalExpression') {
          context.report({ node: node.expression, messageId: 'conditional' });
        }

        if (
          node.expression.type === 'LogicalExpression' &&
          node.expression.operator !== '??'
        ) {
          context.report({ node: node.expression, messageId: 'logical' });
        }

        if (node.expression.type === 'TemplateLiteral') {
          for (const expression of node.expression.expressions) {
            if (expression.type === 'ConditionalExpression') {
              context.report({ node: expression, messageId: 'conditional' });
            }

            if (
              expression.type === 'LogicalExpression' &&
              expression.operator !== '??'
            ) {
              context.report({ node: expression, messageId: 'logical' });
            }
          }
        }
      },
    };
  },
};

const noJsxMap = {
  meta: {
    docs: {
      description: 'disallow .map() and Array.from() in JSX expressions',
    },
    schema: [],
    messages: {
      unexpected: "Use `For` from 'retend' instead of `.map()` in JSX.",
      unexpectedFrom:
        "Use `For` from 'retend' instead of `Array.from()` in JSX.",
    },
  },
  createOnce(context) {
    return {
      JSXExpressionContainer(node) {
        if (node.expression.type !== 'CallExpression') {
          return;
        }

        if (node.expression.callee.type !== 'MemberExpression') {
          return;
        }

        if (node.expression.callee.computed) {
          return;
        }

        if (node.expression.callee.property.type !== 'Identifier') {
          return;
        }

        if (node.expression.callee.property.name === 'map') {
          context.report({
            node: node.expression.callee.property,
            messageId: 'unexpected',
          });
          return;
        }

        if (
          node.expression.callee.property.name === 'from' &&
          node.expression.callee.object.type === 'Identifier' &&
          node.expression.callee.object.name === 'Array'
        ) {
          context.report({
            node: node.expression.callee.property,
            messageId: 'unexpectedFrom',
          });
        }
      },
    };
  },
};

const componentStatementOrder = {
  meta: {
    docs: {
      description: 'enforce Retend component statement order',
    },
    schema: [],
    messages: {
      unexpected:
        'Use Retend component order: props, Cell.source/Cell.task, Cell.derived, handlers, lifecycle, return.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        // One report per component; the next component is still checked.
        components: for (const component of getTopLevelJsxComponents(node)) {
          if (component.body.type !== 'BlockStatement') {
            continue;
          }

          let lastOrder = -1;

          for (const bodyStatement of component.body.body) {
            let order = -1;

            if (bodyStatement.type === 'VariableDeclaration') {
              for (const declaration of bodyStatement.declarations) {
                if (
                  declaration.id.type === 'ObjectPattern' &&
                  declaration.init?.type === 'Identifier' &&
                  declaration.init.name === 'props'
                ) {
                  order = 0;
                }

                if (declaration.init?.type === 'CallExpression') {
                  if (
                    declaration.init.callee.type === 'MemberExpression' &&
                    !declaration.init.callee.computed &&
                    declaration.init.callee.object.type === 'Identifier' &&
                    declaration.init.callee.object.name === 'Cell' &&
                    declaration.init.callee.property.type === 'Identifier'
                  ) {
                    if (
                      declaration.init.callee.property.name === 'source' ||
                      declaration.init.callee.property.name === 'task'
                    ) {
                      order = 1;
                    }

                    if (declaration.init.callee.property.name === 'derived') {
                      order = 2;
                    }

                    if (
                      declaration.init.callee.property.name === 'derivedAsync'
                    ) {
                      order = 2;
                    }
                  }
                }

                if (declaration.init?.type === 'ArrowFunctionExpression') {
                  order = 3;
                }

                if (declaration.init?.type === 'FunctionExpression') {
                  order = 3;
                }

                if (order !== -1 && order < lastOrder) {
                  context.report({
                    node: declaration,
                    messageId: 'unexpected',
                  });
                  continue components;
                }

                if (order > lastOrder) {
                  lastOrder = order;
                }
              }

              continue;
            }

            if (
              bodyStatement.type === 'ExpressionStatement' &&
              bodyStatement.expression.type === 'CallExpression'
            ) {
              if (
                bodyStatement.expression.callee.type === 'Identifier' &&
                bodyStatement.expression.callee.name === 'onSetup'
              ) {
                order = 4;
              }

              if (
                bodyStatement.expression.callee.type === 'Identifier' &&
                bodyStatement.expression.callee.name === 'onConnected'
              ) {
                order = 4;
              }

              if (
                bodyStatement.expression.callee.type === 'MemberExpression' &&
                !bodyStatement.expression.callee.computed &&
                bodyStatement.expression.callee.property.type ===
                  'Identifier' &&
                bodyStatement.expression.callee.property.name === 'listen'
              ) {
                order = 4;
              }
            }

            if (bodyStatement.type === 'ReturnStatement') {
              order = 5;
            }

            if (order !== -1 && order < lastOrder) {
              context.report({ node: bodyStatement, messageId: 'unexpected' });
              continue components;
            }

            if (order > lastOrder) {
              lastOrder = order;
            }
          }
        }
      },
    };
  },
};

const maxComponentLines = {
  meta: {
    docs: {
      description: 'disallow JSX components longer than 100 lines',
    },
    schema: [],
    messages: {
      unexpected: 'Keep JSX components at 100 lines or fewer.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const component of getTopLevelJsxComponents(node)) {
          if (!component.loc) {
            continue;
          }

          if (component.loc.end.line - component.loc.start.line + 1 <= 100) {
            continue;
          }

          context.report({ node: component, messageId: 'unexpected' });
        }
      },
    };
  },
};

const maxJsxComponentsPerFile = {
  meta: {
    docs: {
      description: 'disallow more than 2 JSX components per file',
    },
    schema: [],
    messages: {
      unexpected: 'Keep files to at most 2 top-level JSX components.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        const components = getTopLevelJsxComponents(node);

        if (components.length <= 2) {
          return;
        }

        for (const component of components.slice(2)) {
          context.report({ node: component, messageId: 'unexpected' });
        }
      },
    };
  },
};

const noGetInDerivedAsync = {
  meta: {
    docs: {
      description: 'disallow .get() inside Cell.derivedAsync()',
    },
    schema: [],
    messages: {
      unexpected:
        'Use the get parameter inside Cell.derivedAsync() to track dependencies.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') {
          return;
        }

        if (node.callee.computed) {
          return;
        }

        if (node.callee.object.type !== 'Identifier') {
          return;
        }

        if (node.callee.object.name !== 'Cell') {
          return;
        }

        if (node.callee.property.type !== 'Identifier') {
          return;
        }

        if (node.callee.property.name !== 'derivedAsync') {
          return;
        }

        const callback = node.arguments[0];
        if (callback?.type !== 'ArrowFunctionExpression') {
          if (callback?.type !== 'FunctionExpression') {
            return;
          }
        }

        walkOwnBody(callback.body, (current) => {
          if (
            current.type === 'CallExpression' &&
            current.arguments.length === 0 &&
            current.callee.type === 'MemberExpression' &&
            !current.callee.computed &&
            current.callee.property.type === 'Identifier' &&
            current.callee.property.name === 'get'
          ) {
            context.report({
              node: current.callee.property,
              messageId: 'unexpected',
            });
            return false;
          }

          return true;
        });
      },
    };
  },
};

const noSourceCellProps = {
  meta: {
    docs: {
      description: 'disallow SourceCell in component prop types',
    },
    schema: [],
    messages: {
      unexpected:
        '`SourceCell` should not be exposed through component props. A `SourceCell` represents ownership of mutable state; keep that ownership in the component that owns the source cell. Accept `Cell<T>` instead so the child can observe the value without mutating it, and flow requested mutations back to the owner through an event or callback.',
    },
  },
  createOnce(context) {
    const checkMembers = (name, members) => {
      if (!name.endsWith('Props')) {
        return;
      }

      for (const member of members) {
        if (member.type !== 'TSPropertySignature') {
          continue;
        }

        const type = member.typeAnnotation?.typeAnnotation;
        if (type?.type !== 'TSTypeReference') {
          continue;
        }

        if (type.typeName.type !== 'Identifier') {
          continue;
        }

        if (type.typeName.name !== 'SourceCell') {
          continue;
        }

        context.report({ node: type, messageId: 'unexpected' });
      }
    };

    return {
      TSInterfaceDeclaration(node) {
        checkMembers(node.id.name, node.body.body);
      },
      TSTypeAliasDeclaration(node) {
        if (node.typeAnnotation.type !== 'TSTypeLiteral') {
          return;
        }

        checkMembers(node.id.name, node.typeAnnotation.members);
      },
    };
  },
};

const noCellTypeAlias = {
  meta: {
    docs: {
      description: 'disallow aliasing the Cell type import',
    },
    schema: [],
    messages: {
      unexpected:
        'Do not alias the Retend Cell type. Import Cell directly and write `Cell<T>` instead of `CellType<T>`.',
    },
  },
  createOnce(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value !== 'retend') {
          return;
        }

        for (const specifier of node.specifiers) {
          if (specifier.type !== 'ImportSpecifier') {
            continue;
          }

          if (specifier.imported.type !== 'Identifier') {
            continue;
          }

          if (specifier.imported.name !== 'Cell') {
            continue;
          }

          if (specifier.local.name === 'Cell') {
            continue;
          }

          if (node.importKind !== 'type' && specifier.importKind !== 'type') {
            continue;
          }

          context.report({ node: specifier.local, messageId: 'unexpected' });
        }
      },
    };
  },
};

const noReactImports = {
  meta: {
    docs: {
      description: 'disallow React imports in Retend projects',
    },
    schema: [],
    messages: {
      unexpected:
        "Retend doesn't require React imports. Remove imports from 'react' or 'react-dom'.",
    },
  },
  createOnce(context) {
    return {
      ImportDeclaration(node) {
        if (node.source.value !== 'react') {
          if (node.source.value !== 'react-dom') {
            return;
          }
        }

        context.report({ node: node.source, messageId: 'unexpected' });
      },
    };
  },
};

const noListenInOnSetup = {
  meta: {
    docs: {
      description: 'disallow .listen() inside onSetup()',
    },
    schema: [],
    messages: {
      unexpected:
        '`.listen()` is bound to the component and cleaned up automatically on unmount when called in the component body. `onSetup()` runs after the first render, so a listener wrapped in it is registered late and requires manual cleanup. Call `.listen()` directly in the component body instead.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== 'Identifier') {
          return;
        }

        if (node.callee.name !== 'onSetup') {
          return;
        }

        const callback = node.arguments[0];
        if (callback?.type !== 'ArrowFunctionExpression') {
          if (callback?.type !== 'FunctionExpression') {
            return;
          }
        }

        walkOwnBody(callback.body, (current) => {
          if (
            current.type === 'CallExpression' &&
            current.callee.type === 'MemberExpression' &&
            !current.callee.computed &&
            current.callee.property.type === 'Identifier' &&
            current.callee.property.name === 'listen'
          ) {
            context.report({
              node: current.callee.property,
              messageId: 'unexpected',
            });
            return false;
          }

          return true;
        });
      },
    };
  },
};

const preferBatchSet = {
  meta: {
    docs: {
      description: 'prefer Cell.batch() for sequential cell .set() calls',
    },
    schema: [],
    messages: {
      unexpected: 'Wrap sequential cell .set() calls in a Cell.batch() call.',
    },
  },
  createOnce(context) {
    return {
      BlockStatement(node) {
        let parent = node.parent;
        while (parent) {
          const callee = parent.parent?.callee;
          const isBatchCall =
            callee?.type === 'Identifier'
              ? callee.name === 'batch'
              : callee?.type === 'MemberExpression' &&
                !callee.computed &&
                callee.object.type === 'Identifier' &&
                callee.object.name === 'Cell' &&
                callee.property.type === 'Identifier' &&
                callee.property.name === 'batch';

          if (isBatchCall) {
            if (parent.type === 'ArrowFunctionExpression') {
              return;
            }

            if (parent.type === 'FunctionExpression') {
              return;
            }
          }

          parent = parent.parent;
        }

        const cellNames = new Set();
        let scope = node;
        while (scope) {
          const body =
            scope.type === 'BlockStatement'
              ? scope.body
              : scope.type === 'Program'
                ? scope.body
                : null;

          if (body) {
            for (const scopeStatement of body) {
              if (scopeStatement.type !== 'VariableDeclaration') {
                continue;
              }

              for (const declaration of scopeStatement.declarations) {
                if (declaration.id.type !== 'Identifier') {
                  continue;
                }

                if (!declaration.init) {
                  continue;
                }

                if (!isCellFactoryCall(declaration.init)) {
                  continue;
                }

                cellNames.add(declaration.id.name);
              }
            }
          }

          scope = scope.parent;
        }

        let previousSet = false;
        let reportedRun = false;

        for (const statement of node.body) {
          const isSetCall =
            statement.type === 'ExpressionStatement' &&
            statement.expression.type === 'CallExpression' &&
            statement.expression.callee.type === 'MemberExpression' &&
            !statement.expression.callee.computed &&
            statement.expression.callee.object.type === 'Identifier' &&
            cellNames.has(statement.expression.callee.object.name) &&
            statement.expression.callee.property.type === 'Identifier' &&
            statement.expression.callee.property.name === 'set';

          if (!isSetCall) {
            previousSet = false;
            reportedRun = false;
            continue;
          }

          if (previousSet && !reportedRun) {
            context.report({
              node: statement.expression.callee.property,
              messageId: 'unexpected',
            });
            reportedRun = true;
          }

          previousSet = true;
        }
      },
    };
  },
};

const preferRouterNavigation = {
  meta: {
    docs: {
      description: 'prefer router navigation over window.location or history',
    },
    schema: [],
    messages: {
      unexpected:
        'Use router.navigate() or Link for internal navigation instead of window.location or window.history.',
    },
  },
  createOnce(context) {
    return {
      AssignmentExpression(node) {
        if (node.left.type !== 'MemberExpression') {
          return;
        }

        if (node.left.object.type !== 'MemberExpression') {
          return;
        }

        if (node.left.object.object.type !== 'Identifier') {
          return;
        }

        if (node.left.object.object.name !== 'window') {
          return;
        }

        if (node.left.object.property.type !== 'Identifier') {
          return;
        }

        if (node.left.object.property.name !== 'location') {
          return;
        }

        if (node.left.property.type !== 'Identifier') {
          return;
        }

        if (node.left.property.name !== 'href') {
          return;
        }

        if (node.right.type !== 'Literal') {
          return;
        }

        if (!node.right.raw.startsWith("'/")) {
          if (!node.right.raw.startsWith('"/')) {
            return;
          }
        }

        if (node.right.raw.startsWith("'//")) {
          return;
        }

        if (node.right.raw.startsWith('"//')) {
          return;
        }

        context.report({ node: node.left.property, messageId: 'unexpected' });
      },
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') {
          return;
        }

        if (node.callee.object.type !== 'MemberExpression') {
          return;
        }

        if (node.callee.object.object.type !== 'Identifier') {
          return;
        }

        if (node.callee.object.object.name !== 'window') {
          return;
        }

        if (node.callee.object.property.type !== 'Identifier') {
          return;
        }

        if (
          node.callee.object.property.name === 'location' &&
          node.callee.property.type === 'Identifier' &&
          node.arguments[0]?.type === 'Literal'
        ) {
          if (
            node.callee.property.name !== 'assign' &&
            node.callee.property.name !== 'replace'
          ) {
            return;
          }

          if (!node.arguments[0].raw.startsWith("'/")) {
            if (!node.arguments[0].raw.startsWith('"/')) {
              return;
            }
          }

          if (node.arguments[0].raw.startsWith("'//")) {
            return;
          }

          if (node.arguments[0].raw.startsWith('"//')) {
            return;
          }

          context.report({
            node: node.callee.property,
            messageId: 'unexpected',
          });
          return;
        }

        if (
          node.callee.object.property.name === 'history' &&
          node.callee.property.type === 'Identifier' &&
          node.arguments[2]?.type === 'Literal'
        ) {
          if (
            node.callee.property.name !== 'pushState' &&
            node.callee.property.name !== 'replaceState'
          ) {
            return;
          }

          if (!node.arguments[2].raw.startsWith("'/")) {
            if (!node.arguments[2].raw.startsWith('"/')) {
              return;
            }
          }

          if (node.arguments[2].raw.startsWith("'//")) {
            return;
          }

          if (node.arguments[2].raw.startsWith('"//')) {
            return;
          }

          context.report({
            node: node.callee.property,
            messageId: 'unexpected',
          });
        }
      },
    };
  },
};

const noCellSetInDerived = {
  meta: {
    docs: {
      description: 'disallow cell writes inside Cell.derived()',
    },
    schema: [],
    messages: {
      unexpected:
        'Keep `Cell.derived()` pure. A derived cell should only read dependencies and return a value. Move this `.set()` call into an event handler, a task, or an explicit listener on the source cell that owns the write.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!isRetendCellCall(node, 'derived')) {
          return;
        }

        const callback = node.arguments[0];
        if (callback?.type !== 'ArrowFunctionExpression') {
          if (callback?.type !== 'FunctionExpression') {
            return;
          }
        }

        walkOwnBody(callback.body, (current) => {
          if (current.type !== 'CallExpression') {
            return true;
          }

          if (current.callee.type !== 'MemberExpression') {
            return true;
          }

          if (current.callee.computed) {
            return true;
          }

          if (current.callee.property.type !== 'Identifier') {
            return true;
          }

          if (current.callee.property.name !== 'set') {
            return true;
          }

          // A cell's set() takes one value; Map and URLSearchParams take a
          // key and a value.
          if (current.arguments.length !== 1) {
            return true;
          }

          context.report({
            node: current.callee.property,
            messageId: 'unexpected',
          });
          return false;
        });
      },
    };
  },
};

const requireEffectCleanup = {
  meta: {
    docs: {
      description:
        'require cleanup from effects that create external resources',
    },
    schema: [],
    messages: {
      unexpected:
        'This Retend lifecycle effect creates an external resource but does not return cleanup. Store the listener, interval, animation frame, observer, or subscription handle, then return a function that removes the listener, clears the handle, disconnects the observer, or unsubscribes. Cleanup is how Retend prevents leaked work after the component is destroyed.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!isNamedCall(node, 'onSetup')) {
          if (!isNamedCall(node, 'onConnected')) {
            return;
          }
        }

        const callback = isNamedCall(node, 'onSetup')
          ? node.arguments[0]
          : node.arguments[1];
        if (callback?.type !== 'ArrowFunctionExpression') {
          if (callback?.type !== 'FunctionExpression') {
            return;
          }
        }

        if (!effectCallbackCreatesResource(callback)) {
          return;
        }

        if (effectCallbackReturnsCleanup(callback)) {
          return;
        }

        context.report({ node: callback, messageId: 'unexpected' });
      },
    };
  },
};

const preferOnconnectedForRefDomUse = {
  meta: {
    docs: {
      description: 'prefer onConnected() when setup code reads a DOM ref',
    },
    schema: [],
    messages: {
      unexpected:
        '`onSetup()` can run before a DOM ref has been connected, so this `.get()` can still be null. Use `onConnected(ref, (element) => { ... })` and read the element from the callback parameter instead of calling `ref.get()` during setup.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const component of getTopLevelJsxComponents(node)) {
          if (component.body.type !== 'BlockStatement') {
            continue;
          }

          const refNames = new Set();
          for (const statement of component.body.body) {
            if (statement.type !== 'VariableDeclaration') {
              continue;
            }

            for (const declaration of statement.declarations) {
              if (declaration.id.type !== 'Identifier') {
                continue;
              }

              if (!isRetendCellCall(declaration.init, 'source')) {
                continue;
              }

              if (!isNullLiteral(declaration.init.arguments[0])) {
                continue;
              }

              refNames.add(declaration.id.name);
            }
          }

          if (refNames.size === 0) {
            continue;
          }

          walkTree(component.body, (current) => {
            if (!isNamedCall(current, 'onSetup')) {
              return true;
            }

            if (getContainingFunction(current) !== component) {
              return true;
            }

            const callback = current.arguments[0];
            if (callback?.type !== 'ArrowFunctionExpression') {
              if (callback?.type !== 'FunctionExpression') {
                return true;
              }
            }

            walkOwnBody(callback.body, (inner) => {
              if (inner.type !== 'CallExpression') {
                return true;
              }

              if (inner.callee.type !== 'MemberExpression') {
                return true;
              }

              if (inner.callee.computed) {
                return true;
              }

              if (inner.callee.object.type !== 'Identifier') {
                return true;
              }

              if (!refNames.has(inner.callee.object.name)) {
                return true;
              }

              if (inner.callee.property.type !== 'Identifier') {
                return true;
              }

              if (inner.callee.property.name !== 'get') {
                return true;
              }

              context.report({
                node: inner.callee.property,
                messageId: 'unexpected',
              });
              return false;
            });

            return true;
          });
        }
      },
    };
  },
};

const noQuerySelectorInComponent = {
  meta: {
    docs: {
      description: 'disallow DOM selector queries inside Retend components',
    },
    schema: [],
    messages: {
      unexpected:
        'Do not query the document or component subtree with `querySelector()` inside a Retend component. Use a ref Cell and `onConnected(ref, (element) => { ... })` for DOM access.',
    },
  },
  createOnce(context) {
    return {
      Program(node) {
        for (const component of getTopLevelJsxComponents(node)) {
          walkTree(component.body, (current) => {
            if (current.type !== 'CallExpression') {
              return true;
            }

            if (current.callee.type !== 'MemberExpression') {
              return true;
            }

            if (current.callee.computed) {
              return true;
            }

            if (current.callee.property.type !== 'Identifier') {
              return true;
            }

            if (
              current.callee.property.name !== 'querySelector' &&
              current.callee.property.name !== 'querySelectorAll'
            ) {
              return true;
            }

            context.report({
              node: current.callee.property,
              messageId: 'unexpected',
            });
            return true;
          });
        }
      },
    };
  },
};

const noRawRefCallback = {
  meta: {
    docs: {
      description: 'disallow callback refs in Retend JSX',
    },
    schema: [],
    messages: {
      unexpected:
        'Use a Retend ref cell instead of a callback ref. Declare `const elementRef = Cell.source<HTMLElement | null>(null)`, pass `ref={elementRef}`, and use `onConnected(elementRef, (element) => { ... })` for DOM work.',
    },
  },
  createOnce(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier') {
          return;
        }

        if (node.name.name !== 'ref') {
          return;
        }

        if (node.value?.type !== 'JSXExpressionContainer') {
          return;
        }

        const expression = unwrapExpression(node.value.expression);
        if (expression?.type !== 'ArrowFunctionExpression') {
          if (expression?.type !== 'FunctionExpression') {
            return;
          }
        }

        context.report({ node: expression, messageId: 'unexpected' });
      },
    };
  },
};

const requireScopeName = {
  meta: {
    docs: {
      description: 'require createScope() to receive a readable name',
    },
    schema: [],
    messages: {
      unexpected:
        "Pass a non-empty string name to `createScope()`, for example `createScope('Theme')`. Named scopes produce clearer missing-scope errors and make Retend HMR/debug output easier to understand.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!isNamedCall(node, 'createScope')) {
          return;
        }

        const name = node.arguments[0];
        if (!isStaticStringLiteral(name)) {
          context.report({ node, messageId: 'unexpected' });
          return;
        }

        if (name.value.trim().length > 0) {
          return;
        }

        context.report({ node: name, messageId: 'unexpected' });
      },
    };
  },
};

const noProviderInlineObjectValue = {
  meta: {
    docs: {
      description: 'disallow inline object values on Retend scope providers',
    },
    schema: [],
    messages: {
      unexpected:
        'Do not pass an inline object to a scope Provider. Give the value a name first, for example `const themeScopeValue = { theme, setTheme }`, then pass `value={themeScopeValue}`. Named provider values make scope shape explicit and easier to review.',
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        if (!isProviderElementName(node.openingElement.name)) {
          return;
        }

        const valueAttribute = getJsxAttribute(node, 'value');
        if (valueAttribute?.value?.type !== 'JSXExpressionContainer') {
          return;
        }

        const expression = unwrapExpression(valueAttribute.value.expression);
        if (expression?.type !== 'ObjectExpression') {
          return;
        }

        context.report({ node: expression, messageId: 'unexpected' });
      },
    };
  },
};

const preferLinkForInternalAnchor = {
  meta: {
    docs: {
      description: 'prefer router Link for internal anchors',
    },
    schema: [],
    messages: {
      unexpected:
        'Use `Link` from \'retend/router\' for internal navigation. Plain `<a href="/...">` asks the browser to navigate directly, while `<Link href="/...">` lets the Retend router handle route state, active links, navigation events, and history updates.',
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        if (node.openingElement.name.type !== 'JSXIdentifier') {
          return;
        }

        if (node.openingElement.name.name !== 'a') {
          return;
        }

        const hrefAttribute = getJsxAttribute(node, 'href');
        const href = getStaticStringFromAttribute(hrefAttribute);
        if (href === null) {
          return;
        }

        if (!isInternalHref(href)) {
          return;
        }

        context.report({ node: hrefAttribute.name, messageId: 'unexpected' });
      },
    };
  },
};

const requireNamedHandlersForComplexJsxEvents = {
  meta: {
    docs: {
      description: 'require named handlers for complex JSX event logic',
    },
    schema: [],
    messages: {
      unexpected:
        'Move complex event logic into a named handler above the return statement. Inline handlers are only clear for one simple call or assignment, such as `onClick={() => open.set(false)}`. For multiple statements, branching, variables, awaits, or error handling, use `const handleClick = () => { ... }` and pass `onClick={handleClick}` so the event behavior has a name and can be reviewed separately from markup.',
    },
  },
  createOnce(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier') {
          return;
        }

        if (!/^on[A-Z]/u.test(node.name.name)) {
          return;
        }

        if (node.value?.type !== 'JSXExpressionContainer') {
          return;
        }

        const expression = unwrapExpression(node.value.expression);
        if (expression?.type !== 'ArrowFunctionExpression') {
          if (expression?.type !== 'FunctionExpression') {
            return;
          }
        }

        if (isSimpleInlineHandler(expression)) {
          return;
        }

        context.report({ node: expression, messageId: 'unexpected' });
      },
    };
  },
};

const jsxPropsOrder = {
  meta: {
    docs: {
      description: 'enforce JSX attribute order',
    },
    schema: [],
    messages: {
      unexpected:
        'Move `{{current}}` before `{{previous}}`. Use JSX attribute order: ref/key, other props, class, event handlers and function props, style.',
    },
  },
  createOnce(context) {
    const getRank = (attribute) => {
      const name = getJsxAttributeName(attribute);
      if (name === null) {
        return null;
      }

      // `ref` and `key` are special JSX attributes, not props.
      if (name === 'ref' || name === 'key') {
        return 0;
      }

      if (name === 'class' || name === 'className') {
        return 2;
      }

      if (name === 'style') {
        return 4;
      }

      if (getRetendEventAttributeParts(name)) {
        return 3;
      }

      if (attribute.value?.type === 'JSXExpressionContainer') {
        const expression = unwrapExpression(attribute.value.expression);
        if (
          expression?.type === 'ArrowFunctionExpression' ||
          expression?.type === 'FunctionExpression'
        ) {
          return 3;
        }
      }

      return 1;
    };

    return {
      JSXElement(node) {
        let maxRank = -1;
        let maxRankName = null;

        for (const attribute of node.openingElement.attributes) {
          if (attribute.type !== 'JSXAttribute') {
            // Spread contents are unknown and override earlier props,
            // so restart ordering after them.
            maxRank = -1;
            maxRankName = null;
            continue;
          }

          const rank = getRank(attribute);
          if (rank === null) {
            continue;
          }

          const name = getJsxAttributeName(attribute);
          if (rank < maxRank) {
            context.report({
              node: attribute.name,
              messageId: 'unexpected',
              data: { current: name, previous: maxRankName },
            });
            continue;
          }

          maxRank = rank;
          maxRankName = name;
        }
      },
    };
  },
};

const plugin = {
  meta: {
    name: 'retend',
  },
  rules: {
    'component-statement-order': componentStatementOrder,
    'invalid-event-modifiers': invalidEventModifiers,
    'jsx-props-order': jsxPropsOrder,
    'max-component-lines': maxComponentLines,
    'max-jsx-components-per-file': maxJsxComponentsPerFile,
    'no-async-component': noAsyncComponent,
    'no-cell-mutation-without-set': noCellMutationWithoutSet,
    'no-cell-set-in-derived': noCellSetInDerived,
    'no-cell-type-alias': noCellTypeAlias,
    'no-source-cell-props': noSourceCellProps,
    'no-classname': noClassName,
    'no-inline-object-type': noInlineObjectType,
    'no-module-cell': noModuleCell,
    'no-manual-async-state': noManualAsyncState,
    'no-module-jsx': noModuleJsx,
    'task-define-at-component-level': taskDefineAtComponentLevel,
    'props-destructure-first': propsDestructureFirst,
    'no-templated-class': noTemplatedClass,
    'valid-teleport-selector': validTeleportSelector,
    'no-get-in-derived-async': noGetInDerivedAsync,
    'no-get-in-jsx': noGetInJsx,
    'no-derived-in-jsx': noDerivedInJsx,
    'no-if-three-args': noIfThreeArgs,
    'no-jsx-control-flow': noJsxControlFlow,
    'no-jsx-map': noJsxMap,
    'no-listen-in-onsetup': noListenInOnSetup,
    'no-provider-inline-object-value': noProviderInlineObjectValue,
    'no-query-selector-in-component': noQuerySelectorInComponent,
    'no-raw-ref-callback': noRawRefCallback,
    'no-react-imports': noReactImports,
    'prefer-batch-set': preferBatchSet,
    'prefer-cell-task': preferCellTask,
    'prefer-link-for-internal-anchor': preferLinkForInternalAnchor,
    'prefer-onconnected-for-ref-dom-use': preferOnconnectedForRefDomUse,
    'prefer-router-navigation': preferRouterNavigation,
    'require-effect-cleanup': requireEffectCleanup,
    'require-named-handlers-for-complex-jsx-events':
      requireNamedHandlersForComplexJsxEvents,
    'require-scope-name': requireScopeName,
    'require-submit-prevent': requireSubmitPrevent,
  },
};

export { plugin };
export default eslintCompatPlugin(plugin);
