from __future__ import print_function
import fcntl
import os
import signal
import subprocess
import sys

home_dir = os.path.expanduser('~')
app_dir = os.environ.get('REMOTE_APP_DIR', os.path.join(home_dir, 'course-design', 'movie-web'))
java_home = os.environ.get('JAVA_HOME', '/usr/java/jdk1.8.0_271')
hadoop_home = os.environ.get('HADOOP_HOME', os.path.join(home_dir, 'hadoop-3.1.3'))
spark_home = os.environ.get('SPARK_HOME', os.path.join(home_dir, 'spark'))

stream_host = os.environ.get('STREAM_HOST', '127.0.0.1')
stream_port = os.environ.get('STREAM_PORT', '9999')
callback_url = os.environ.get('STREAM_CALLBACK_URL', 'http://127.0.0.1:3001/api/stream/spark-batch')
checkpoint_dir = os.environ.get('STREAM_CHECKPOINT_DIR', '/tmp/movie-stream-checkpoint')

lock = open(os.path.join(app_dir, 'spark-stream.lock'), 'w')
fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)

environment = os.environ.copy()
environment.update({
    'JAVA_HOME': java_home,
    'HADOOP_HOME': hadoop_home,
    'HADOOP_CONF_DIR': os.path.join(hadoop_home, 'etc', 'hadoop'),
    'SPARK_HOME': spark_home,
    'SPARK_CONF_DIR': os.path.join(spark_home, 'conf'),
    'STREAM_HOST': stream_host,
    'STREAM_PORT': stream_port,
    'STREAM_CALLBACK_URL': callback_url,
    'STREAM_CHECKPOINT_DIR': checkpoint_dir,
})
environment['PATH'] = environment['JAVA_HOME'] + '/bin:' + environment['HADOOP_HOME'] + '/bin:' + environment.get('PATH', '')

command = [
    os.path.join(spark_home, 'bin', 'spark-submit'),
    '--class', 'com.octave.RatingStreamProcessor',
    '--master', 'local[2]',
    '--driver-memory', '512m',
    '--conf', 'spark.sql.shuffle.partitions=2',
    '--conf', 'spark.default.parallelism=2',
    '--conf', 'spark.driver.maxResultSize=64m',
    '--conf', 'spark.ui.enabled=false',
    '--conf', 'spark.sql.adaptive.enabled=false',
    os.path.join(app_dir, 'movie-als-1.0.jar'),
]

process = subprocess.Popen(command, env=environment, preexec_fn=os.setsid)

def handle_signal(signum, frame):
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except OSError:
        pass

signal.signal(signal.SIGTERM, handle_signal)
signal.signal(signal.SIGINT, handle_signal)

sys.exit(process.wait())
