// Reports the change right away, not in a setState callback: that callback runs a task later, after a click
// on another query has already switched the editor away and the edit is lost.
export function changeOption(_ref, option, value) {
  const options = { ..._ref.props.options, [option]: value };
  _ref.setState({ options });
  _ref.props.optionsChanged(options);
}
