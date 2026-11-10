function supportsPlatform(provider, platform) {
    const { platforms } = provider.capabilities;
    return platforms === "*" || platforms.includes(platform);
}
function byPriority(left, right) {
    return left.capabilities.priority - right.capabilities.priority;
}
export class ClipboardProviderRegistry {
    providers = [];
    constructor(providers = []) {
        for (const provider of providers) {
            this.register(provider);
        }
    }
    register(provider) {
        this.providers.push(provider);
        return this;
    }
    getProviders(platform) {
        return this.providers.filter((provider) => supportsPlatform(provider, platform)).sort(byPriority);
    }
    async getEligible(context) {
        const eligible = [];
        for (const provider of this.getProviders(context.platform)) {
            if (await provider.isAvailable(context)) {
                eligible.push(provider);
            }
        }
        return eligible;
    }
    async read(context) {
        const attempts = [];
        for (const provider of this.getProviders(context.platform)) {
            const isAvailable = await provider.isAvailable(context);
            if (!isAvailable) {
                attempts.push({
                    providerId: provider.capabilities.id,
                    available: false,
                    imageFound: false,
                    skipped: true,
                });
                continue;
            }
            const result = await provider.read(context);
            attempts.push({
                providerId: provider.capabilities.id,
                available: result.available,
                imageFound: result.image !== null,
                skipped: false,
            });
            if (result.image) {
                return { image: result.image, attempts };
            }
        }
        return { image: null, attempts };
    }
}
