// Lets node resolve the extensionless relative imports the frontend sources use.
import { registerHooks } from 'node:module';

registerHooks({
	resolve(specifier, context, next) {
		try {
			return next(specifier, context);
		} catch (e) {
			if (specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
			throw e;
		}
	},
});
