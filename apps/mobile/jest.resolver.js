/** Reanimated's own mock still sets up its native side, which tests don't have. */
module.exports = (request, options) => {
  if (request !== "./initializers") return options.defaultResolver(request, options);
  const extensions = options.extensions?.filter((ext) => !ext.includes("native"));
  return options.defaultResolver(request, { ...options, extensions });
};
