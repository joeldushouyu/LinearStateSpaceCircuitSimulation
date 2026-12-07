"""Headless driver for the repo's Python simulator (no plotly/matplotlib windows).

Mirrors main.simulation_main() but returns the data instead of plotting it.
Run with the repo directory on sys.path.
"""
import os
import sys
import contextlib
import io

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, REPO)

import matplotlib
matplotlib.use("Agg")
import numpy as np

from FormNetworkMatrix import system_realization, ExternalSwitch
from SimulationMessage import (MessageManager, VoltageCurrentMessage,
                               OversamplingMessage, SwitchMessage, SystemTimeMessage)
from Simulation import (VoltageCurrentSimulationModule, SystemClockSimulationModule,
                        SwitchSimulationModule, SwitchOversampleModule,
                        StateSpaceSimulationModule)


HALF_BRIDGE_LLC = [
    "Vin, NSource, 0, 1000, 0",
    "S1, NSource, NSW, ON, 100000.0, 0.5, 0.0",
    "VMSw1, NSource, NSW",
    "S2, NSW, 0, OFF, 100000.0, 0.5, 0.0",
    "VMSw2, NSW, 0",
    "AML1, NSW, NR",
    "L1, NR, NLR, 60e-6",
    "VML1, NR, NLR",
    "VMC1, NLR, NC",
    "C1, NLR, NC, 24e-9",
    "LS0, NC, 0, 280e-6, [LS1, LS2], [0.99, 0.99]",
    "VMp, NC, 0",
    "LS1, N3, 0, 968e-9, [LS0, LS2], [0.99, 0.99]",
    "AMD1, N3, N3AM",
    "VMD1, N3AM, N5",
    "D1, N3AM, N5, OFF, VMD1, AMD1",
    "VMS1, N3, 0",
    "LS2, 0, N4, 968e-9, [LS0, LS1], [0.99, 0.99]",
    "AMD2, N4, N4AM",
    "VMD2, N4AM, N5",
    "D2, N4AM, N5, OFF, VMD2, AMD2",
    "VMS2, N4, 0",
    "AMIout, N5, N6",
    "C2, N6, 0, 1000e-6",
    "Rout, N6, 0, 0.48",
    "VMout, N6, 0",
]


def run(netlist, end_t, iteration_frequency, supress=True, method=0, quiet=True,
        hook=None):
    """Run a simulation. Returns (state_space_module, network_matrix).

    method: 0 = Pade(0,3) [default in repo], 1 = Pade(0,2), 2 = Radau IIA.
    hook: optional callable(state_space_module) run before the clock starts.
    """
    sink = io.StringIO() if quiet else sys.stdout
    with contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
        net = system_realization(list(netlist), supress)
        mm = MessageManager()
        time_msg = SystemTimeMessage(message_manager=mm)
        sw_msgs = [SwitchMessage(message_manager=mm) for _ in net.external_switch_labels]
        src_msgs = [VoltageCurrentMessage(manager=mm) for _ in net.u_labels]
        over_msg = OversamplingMessage(message_manager=mm)

        ss = StateSpaceSimulationModule(network_matrix=net, iteration_frequency=iteration_frequency)
        if method != 0:
            # the repo caches the discretisation per topology on first visit;
            # clear it so the requested method is used everywhere
            ss.numberical_integrate_method = method
            ss.M_cache = {}
            ss.swap_col_and_update([])
        over = SwitchOversampleModule(network_matrix=net, sample_frequency=iteration_frequency,
                                      oversample_message=over_msg)
        srcs = [VoltageCurrentSimulationModule(net.m_column_labels_to_obj_map[lab], src_msgs[i])
                for i, lab in enumerate(net.u_labels)]
        sws = []
        for i, lab in enumerate(net.external_switch_labels):
            ele = net.m_column_labels_to_obj_map[lab]
            if isinstance(ele, ExternalSwitch):
                sws.append(SwitchSimulationModule(ele, sw_msgs[i], system_clock_frequency=iteration_frequency))
        clock = SystemClockSimulationModule(iteration_frequency, time_msg)
        time_msg.attach(over)
        time_msg.attach(ss)
        for m in srcs:
            time_msg.attach(m)
        for m in sws:
            time_msg.attach(m)
        for m in sws:
            m.switch_message.attach(over)
        for m in srcs:
            m.voltage_current_source_message.attach(ss)
        over.oversample_message.attach(ss)
        clock.update_list_of_node_module([ss, over] + srcs + sws)
        if hook is not None:
            hook(ss)
        clock.start_simuation(end_t)
    return ss, net


def outputs(ss, net):
    t = np.array(ss.time_t)
    y = np.array(ss.y_output, dtype=np.float64)
    labels = []
    for lab in net.y_labels:
        ele = net.m_column_labels_to_obj_map[lab]
        labels.append(ele.name)
    return t, y, labels
