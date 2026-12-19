## Summary

<!-- Briefly describe what this PR changes and why. -->

## Related Issue

<!-- e.g. Closes #12 -->

## Checklist

- [ ] Targets GNOME Shell 49 / 50 APIs (verified, no invented methods)
- [ ] All signals tracked via `SignalTracker` and all sources/monitors via `ResourceManager`
- [ ] No background polling or permanent daemon introduced
- [ ] `glib-compile-schemas --strict schemas/` passes
- [ ] `node --input-type=module --check` passes for all modified JS files
- [ ] `gjs -m scripts/test-unit.js` passes
- [ ] Tested enable/disable cleanly without Shell errors in logs
- [ ] Documentation / `CHANGELOG.md` updated if needed
