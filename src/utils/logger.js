/**
 * Structured logging utility implementing the wide events pattern.
 * 
 * Core principles:
 * - Emit a single structured event per operation with rich context
 * - Include high-cardinality fields (userId, requestId, entityId)
 * - Include business context (action, entityType, status)
 * - Use only 'info' for normal operations and 'error' for failures
 * - Never log unstructured strings - always use structured data
 */

// Generate a simple request ID for tracking
const generateRequestId = () => {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
};

/**
 * Create a wide event log entry with full context.
 * 
 * @param {Object} params - Log parameters
 * @param {string} params.level - 'info' or 'error'
 * @param {string} params.action - The action being performed (e.g., 'license_application_submit')
 * @param {string} params.status - 'started', 'success', or 'failed'
 * @param {string} [params.userId] - User ID (high cardinality)
 * @param {string} [params.entityType] - Entity type (e.g., 'LicenseApplication', 'Hawker')
 * @param {string} [params.entityId] - Entity ID (high cardinality)
 * @param {string} [params.errorCode] - Error code for categorization
 * @param {string} [params.errorMessage] - Human-readable error message
 * @param {Object} [params.metadata] - Additional structured metadata
 * @param {number} [params.durationMs] - Operation duration in milliseconds
 */
export const logEvent = ({
  level = 'info',
  action,
  status,
  userId,
  entityType,
  entityId,
  errorCode,
  errorMessage,
  metadata = {},
  durationMs,
}) => {
  const timestamp = new Date().toISOString();
  const requestId = generateRequestId();
  
  const logEntry = {
    timestamp,
    requestId,
    level,
    action,
    status,
    ...(userId && { userId }),
    ...(entityType && { entityType }),
    ...(entityId && { entityId }),
    ...(errorCode && { errorCode }),
    ...(errorMessage && { errorMessage }),
    ...(durationMs !== undefined && { durationMs }),
    ...metadata,
    // Environment context
    env: import.meta.env.MODE || 'development',
    // App context
    appVersion: import.meta.env.VITE_APP_VERSION || 'unknown',
  };

  // Output as structured JSON
  if (level === 'error') {
    // eslint-disable-next-line no-console
    console.error(JSON.stringify(logEntry));
  } else {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(logEntry));
  }

  return requestId;
};

/**
 * Log operation start - returns a function to log completion
 * Use for async operations to track duration
 * 
 * @param {Object} params - Same as logEvent except status
 * @returns {Function} Call with {status, errorCode, errorMessage, metadata} to complete
 */
export const logOperation = (params) => {
  const startTime = performance.now();
  const requestId = logEvent({
    ...params,
    status: 'started',
  });

  return ({
    status,
    errorCode,
    errorMessage,
    metadata = {},
  } = {}) => {
    const durationMs = Math.round(performance.now() - startTime);
    logEvent({
      ...params,
      status,
      requestId,
      errorCode,
      errorMessage,
      durationMs,
      metadata,
    });
    return requestId;
  };
};

/**
 * Helper for logging Supabase query operations
 * 
 * @param {Object} params
 * @param {string} params.operation - 'select', 'insert', 'update', 'delete', 'upsert'
 * @param {string} params.table - Table name
 * @param {string} params.userId - User making the request
 * @param {Function} queryFn - Async function that executes the query
 * @returns {Promise} Result of queryFn
 */
export const logSupabaseQuery = async ({
  operation,
  table,
  userId,
  queryFn,
}) => {
  const complete = logOperation({
    action: `supabase_${operation}`,
    userId,
    entityType: table,
  });

  try {
    const result = await queryFn();
    
    if (result.error) {
      complete({
        status: 'failed',
        errorCode: `supabase_${operation}_error`,
        errorMessage: result.error.message,
        metadata: { table, errorDetails: result.error },
      });
      return result;
    }

    complete({
      status: 'success',
      metadata: { table, rowsAffected: result.data?.length || 1 },
    });
    return result;
  } catch (error) {
    complete({
      status: 'failed',
      errorCode: 'unexpected_error',
      errorMessage: error.message,
      metadata: { table, stack: error.stack },
    });
    throw error;
  }
};

// Convenience methods
export const logInfo = (action, status, extra = {}) =>
  logEvent({ level: 'info', action, status, ...extra });

export const logError = (action, status, error, extra = {}) =>
  logEvent({
    level: 'error',
    action,
    status,
    errorCode: error?.code || 'unknown_error',
    errorMessage: error?.message || String(error),
    ...extra,
  });