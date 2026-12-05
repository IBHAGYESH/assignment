import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';
import { isDateString } from './validation';

export const dateTimeScalar = new GraphQLScalarType({
  name: 'DateTime',
  serialize(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString();
    }

    if (typeof value === 'string') {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }

    throw new GraphQLError('DateTime cannot represent this value');
  },
  parseValue(value) {
    if (typeof value !== 'string') {
      throw new GraphQLError('DateTime must be a string');
    }

    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new GraphQLError('DateTime must be a valid ISO-8601 value');
    }

    return parsed.toISOString();
  },
  parseLiteral(ast) {
    if (ast.kind !== Kind.STRING) {
      throw new GraphQLError('DateTime must be a string');
    }

    const parsed = new Date(ast.value);
    if (Number.isNaN(parsed.getTime())) {
      throw new GraphQLError('DateTime must be a valid ISO-8601 value');
    }

    return parsed.toISOString();
  }
});

export const dateScalar = new GraphQLScalarType({
  name: 'Date',
  serialize(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return value.toISOString().slice(0, 10);
    }

    if (typeof value === 'string' && isDateString(value)) {
      return value;
    }

    throw new GraphQLError('Date cannot represent this value');
  },
  parseValue(value) {
    if (typeof value !== 'string' || !isDateString(value)) {
      throw new GraphQLError('Date must use YYYY-MM-DD format');
    }

    return value;
  },
  parseLiteral(ast) {
    if (ast.kind !== Kind.STRING || !isDateString(ast.value)) {
      throw new GraphQLError('Date must use YYYY-MM-DD format');
    }

    return ast.value;
  }
});
